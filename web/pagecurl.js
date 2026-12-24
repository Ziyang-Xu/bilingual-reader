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
  // back of the leaf (the facing page to come), moved onto the back, mirrored as paper's back is, and
  // taken home again as the leaf lies down.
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
    let home = null;                                               // (opts.back taken back to its place)
    if (opts.back) {
      // a point x of the leaf turns over the spine to w - x of the facing page: its back shows that page flipped
      const pg = opts.back, hole = document.createElement('div'), was = {};
      const lay = { position: 'absolute', left: '0', top: '0', margin: '0', transformOrigin: '0 0', transform: `matrix(-1,0,0,1,${pg.offsetWidth || w},0)` };
      Object.assign(hole.style, { flex: 'none', width: `${pg.offsetWidth}px`, height: `${pg.offsetHeight}px` });
      pg.before(hole);                                             // (its place kept: the page beside it does not move)
      const move = (to, before) => { try { to.moveBefore(pg, before); } catch { to.insertBefore(pg, before); } };
      for (const k in lay) was[k] = pg.style[k];
      move(back, null);
      Object.assign(pg.style, lay);
      back.classList.add('page');
      home = () => {
        home = null;
        if (hole.isConnected) { move(hole.parentElement, hole); Object.assign(pg.style, was); }
        hole.remove();
      };
    } else if (parch) back.style.setProperty('--leaf-back', `url(${parch.toDataURL()}) 0 0 / 100% 100%, #e9d8b0`);

    const m = (a, b, c, d, e, f) => `matrix(${a.toFixed(5)},${b.toFixed(5)},${c.toFixed(5)},${d.toFixed(5)},${e.toFixed(2)},${f.toFixed(2)})`;
    const t0 = performance.now();
    function frame(now) {
      if (over) return;                          // (put down meanwhile: drawn once more, it cut the page's corner off for good)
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
      // (a back that is the next page stays when the leaf is down: the shade on it goes as it comes to lie flat)
      if (opts.back) sheen.style.opacity = Math.min(1, (1 - e) * 6).toFixed(3);
      const a = 1 - 2 * n[0] * n[0], b = -2 * n[0] * n[1], d = 1 - 2 * n[1] * n[1], r = 2 * (M[0] * n[0] + M[1] * n[1]);
      refl.style.transform = m(a, b, b, d, r * n[0], r * n[1]);
      if (t < 1) requestAnimationFrame(frame);
      else if (reverse || opts.host || opts.back) finish();
      else { box.classList.add('end'); setTimeout(done, 160); }
    }
    let over = false;
    function finish() {
      if (over) return;
      over = true;
      home?.();
      if (opts.host) { done(); box.remove(); return; }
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
  const GLDUR = 1080, NX = 72, NY = 96, FADE = 65, HOLLOW = 9;   // (px up: how close to the page a leaf takes on the binding's shade)
  const VS = `
attribute vec2 a;
uniform vec2 size, origin, view, eye, canvas;
uniform vec3 fold;
uniform float side, dist, zmax, dep;
uniform vec4 flap;                                // (a leaf riffled: its angle at the spine, at the fore edge, its height; w 1)
uniform float shadowK;                            // (over 0: its shadow on what lies flat, not the leaf)
//LAMP
varying float vA, vY, vZ, vX;
varying vec3 vSF, vSB;
varying float vT, vEd, vEy;
const float PI = 3.14159265;
const vec3 L0 = vec3(-0.30, -0.40, 0.866);
void main() {
  vec2 p = a * size;
  vec2 n = vec2(cos(fold.y), sin(fold.y));
  // (dep: how far this leaf lies under the top one of those turned together. All of them are rolled
  // round one axis, at fold.z over the top leaf: each on its own circle, dep further out, so they
  // keep their distance all the way round; each as long as the others, the outer ones, going round
  // further, come out of the roll shorter: their edges step back one after another, a fan)
  float R0 = fold.z, R = R0 + dep, u = dot(p - vec2(fold.x, size.y), n), th = 0.0;
  vec3 q = vec3(p, -dep);
  if (u > 0.0) {
    if (R < 0.05) { th = PI; q = vec3(p - 2.0 * u * n, 0.05 + dep); }
    else if (u < PI * R) { th = u / R; q = vec3(p - u * n + R * sin(th) * n, R0 - R * cos(th)); }
    else { th = PI; q = vec3(p - u * n - (u - PI * R) * n, R0 + R); }
  }
  // (a leaf let go by the thumb: hinged at the spine, its angle there running ahead of its fore
  // edge's, which the air holds back: an arc, its length kept. The foot's corner a little ahead of
  // the head's, as the thumb lets it go)
  if (flap.w > 0.5) {
    float a0 = flap.x, a1 = clamp(flap.y + 0.2 * sin(flap.y) * (a.y - 0.5), 0.0, PI), k = (a1 - a0) / size.x;
    th = a0 + k * p.x;
    vec2 xz = abs(k) < 1e-5 ? vec2(cos(a0), sin(a0)) * p.x : vec2(sin(th) - sin(a0), cos(a0) - cos(th)) / k;
    q = vec3(xz.x, p.y, xz.y + flap.z);
    n = vec2(1.0, 0.0);
  }
  vEd = (1.0 - a.x) * size.x;
  vEy = min(a.y, 1.0 - a.y) * size.y;
  vec3 N = vec3(-sin(th) * n, cos(th));
  vec2 X = origin + vec2(side * q.x, q.y);
  float w = (dist - q.z) / dist;
  if (shadowK > 0.0) { X += max(q.z, 0.0) * vec2(0.35, 0.46); w = 1.0; }
  vec2 s = eye + (X - eye) / w;
  // a point lying flat is lit as flat from either side: a triangle across a roll thinner than the
  // mesh (the last frames) joins a flat point to a turned-over one, and lit from -1 to 1 it drew a
  // dark line by the spine that moved from frame to frame
  // and a roll thinner than the mesh is not lit at all: a point of the mesh that fell in it took
  // the shade of its dark side and smeared it over the cells round it, there one frame, gone the next
  float lit = flap.w > 0.5 ? smoothstep(0.0, 0.14, min(th, PI - th)) : smoothstep(0.6, 2.0, R / (size.x / ${NX}.0));
  // (lit by the lamp where each point is, its light on the window there taken off: #lamp, over the
  // turning leaf as over the page, puts it back; without the lamp, by a light from above left)
  vec3 f = vec3(dot(N, L0) / L0.z), b = vec3(dot(-N, L0) / L0.z);
  if (lampS.w > 0.5) {
    vec3 P = vec3(canvas + X, q.z), n3 = vec3(side * N.x, N.y, N.z), under = lampLight(vec3(canvas + s, 0.0), vec3(0.0, 0.0, 1.0), 1.0);
    f = lampLight(P, n3, 1.0) / under; b = lampLight(P, -n3, 1.0) / under;
  }
  // (a whole page standing, not the narrow side of a roll: paper takes the room's light from all
  // about and lets some through — lit as the roll's side, the fan stood grey as card)
  if (flap.w > 0.5) lit *= 0.3;
  vSF = th > PI - 0.001 ? vec3(1.0) : mix(vec3(1.0), f, lit);
  vSB = th < 0.001 ? vec3(1.0) : mix(vec3(1.0), b, lit);
  vT = th;
  vA = a.x; vY = a.y;
  vZ = q.z; vX = q.x;                               // where it is now: from the spine (towards the side left), up
  gl_Position = vec4((s.x / view.x * 2.0 - 1.0) * w, (1.0 - s.y / view.y * 2.0) * w, -q.z / zmax * w, w);
}`;
  const FS = `
precision highp float;
uniform sampler2D tF, tB;
uniform highp sampler2D tGF, tGB;
uniform float plainF, plainB, side, wide, dpr, crease, shadowK;
uniform vec3 shiftF, shiftB;
uniform vec2 gutter;                              // (columns of the gutter tables, out from the spine: front, back)
uniform vec3 paper, edgeC, tintD;
varying float vA, vY, vZ, vX;
varying vec3 vSF, vSB;
varying float vT, vEd, vEy;
const float PI = 3.14159265, HOLLOW = ${HOLLOW}.0;
// A leaf lying in the open book dips into the gutter near the spine, and the reader shows its pages
// so (book.js, bendLook; gutterTex: to the very pixel). So does the leaf, as far as it lies on the
// page it leaves (its front) or on the one it comes to (its back): by its height, not its turn (by
// the spine, in the last frames, one cell of the mesh joins a point not yet turned to one turned
// over). dd: how far out on the page (of its width) this point is.
float bentBy(float dd, highp sampler2D lut, float N, float lie) {
  float k = floor(abs(vX) * dpr);      // (how far out from the spine, here: interpolated as a distance, across the cell by the spine it came out 4 px for 1)
  if (k >= N || lie <= 0.0) return dd;
  vec4 v = texture2D(lut, vec2((k + 0.5) / N, 0.5));
  float off = (floor(v.r * 255.0 + 0.5) * 256.0 + floor(v.g * 255.0 + 0.5)) - 32768.0;
  return clamp(dd + lie * off / (wide * dpr), 0.0, 1.0);
}
float bent(float dd, highp sampler2D lut, float N) { return bentBy(dd, lut, N, 1.0 - smoothstep(0.5, 10.0, vZ)); }
vec4 face(sampler2D t, float s) { return texture2D(t, vec2(s, vY)); }
// (a leaf from between, riffled past: its own print not to hand, the face's stands for it, the body
// of the page (by.x to by.y of its height, rows with no print) turned round by by.z; head and foot
// lines as they are. Cut only between lines: bodyGaps)
vec4 faceAt(sampler2D t, float s, vec3 by) {
  float v = by.z > 0.0 && vY > by.x && vY < by.y ? by.x + mod(vY - by.x + by.z, by.y - by.x) : vY;
  return texture2D(t, vec2(s, v));
}
// The light the reader lays over its pages (book.js: #roomLight multiplied, #roomShine dodged; the
// stars' #starShade, #starLight), taken onto the leaf, which is drawn above those sheets. Laid over
// the leaf by the browser they put the flat book's gutter and shadows on paper in the air, a line
// across it where the spine lay under it: the leaf looked seen through. Lying, the leaf takes what
// the sheets have there, to the pixel; lifted, the room's light without what is the book's own (its
// gutter and page edges, bridged from either side), and none of the stars' pattern
uniform sampler2D tRm, tRd, tSm, tSd;
uniform vec4 rRoom, rStar;                // where each pair lies on the window [x, y, w, h]; w 0: none
uniform vec4 onWin;                       // the canvas on the window: x, y, window px a device px, device height
uniform vec4 leafAt;                      // on the window: the spine's x, the page's width, its top and bottom
vec4 laid(sampler2D t, vec4 r, vec2 at) {
  vec2 u = (at - r.xy) / max(r.zw, vec2(1.0));
  float in_ = step(0.0, u.x) * step(0.0, u.y) * step(u.x, 1.0) * step(u.y, 1.0);
  return texture2D(t, u) * in_;
}
void roomAt(vec2 at, out vec3 m, out vec3 d) {
  vec4 a = laid(tRm, rRoom, at);
  m = a.rgb + 1.0 - a.a; d = laid(tRd, rRoom, at).rgb;
}
const float BRIDGE = 30.0;                // (px either side of the spine, and in from the edges, left out)
void roomFree(vec2 at, out vec3 m, out vec3 d) {
  float s = at.x - leafAt.x, y = clamp(at.y, leafAt.z + BRIDGE, leafAt.w - BRIDGE);
  if (abs(s) < BRIDGE) {
    vec3 m1, d1, m2, d2;
    roomAt(vec2(leafAt.x - BRIDGE, y), m1, d1); roomAt(vec2(leafAt.x + BRIDGE, y), m2, d2);
    float f = (s + BRIDGE) / (2.0 * BRIDGE);
    m = mix(m1, m2, f); d = mix(d1, d2, f);
  } else roomAt(vec2(leafAt.x + sign(s) * min(abs(s), leafAt.y - BRIDGE), y), m, d);
}
vec3 shone(vec3 c, float a, float down) {
  vec2 at = onWin.xy + vec2(gl_FragCoord.x, onWin.w - gl_FragCoord.y) * onWin.z;
  if (rRoom.z > 0.0) {
    vec3 m, d, m1, d1;
    roomFree(at, m, d); roomAt(at, m1, d1);
    m = mix(m, m1, down); d = mix(d, d1, down);
    c = min(c * m / max(1.0 - d, vec3(0.004)), vec3(a));
  }
  if (rStar.z > 0.0) {
    vec4 k = laid(tSm, rStar, at), l = laid(tSd, rStar, at);
    c = min(c * mix(vec3(1.0), k.rgb + 1.0 - k.a, down) / max(1.0 - l.rgb * down, vec3(0.004)), vec3(a));
  }
  return c;
}
// the reader darkens each page toward the spine: a dark band by it (style.css, .sheet::after) and in
// the last couple of px the crease (the inset shadow of .sheet::before, light and dim only). The
// paper carries its own, printed in its picture, and keeps it as it lifts. Paper from farther out,
// come down over the spine in the last of the turn, takes on, as it settles into the hollow, what the
// place has more than it: the more the lower, the crease's thin line only as it comes quite down.
// (Carried by the paper alone, the leaf came down bright over the spine and the shade fell in a
// single frame; drawn by the place at any height, it lay across a leaf still in the air, as if the
// gutter under it showed through.)
float hollow(float d, float down) {
  float b = d < 6.0 ? mix(0.42, 0.2, d / 6.0) : d < 26.0 ? mix(0.2, 0.07, (d - 6.0) / 20.0) : d < 70.0 ? mix(0.07, 0.0, (d - 26.0) / 44.0) : 0.0;
  float k = d < 0.75 ? mix(0.21, 0.114, d / 0.75) : d < 1.75 ? mix(0.114, 0.041, d - 0.75) : d < 2.75 ? mix(0.041, 0.0, d - 1.75) : 0.0;
  return 1.0 - (1.0 - down * b) * (1.0 - crease * down * down * down * k);
}
// c (premultiplied) as printed own px out from the spine, lying at px out from it, down: how far
vec3 settled(vec4 c, float own, float at, float down) {
  float had = hollow(own, 1.0), more = max(0.0, hollow(at, down) - had) / (1.0 - had);
  return mix(c.rgb, tintD * c.a, more);
}
void main() {
  if (shadowK > 0.0) {                            // (soft the more the higher)
    float e = 0.03 + max(vZ, 0.0) / (wide * 1.1);
    float soft = smoothstep(0.0, e, 1.0 - vA) * smoothstep(0.0, e, vY) * smoothstep(0.0, e, 1.0 - vY);
    gl_FragColor = vec4(0.0, 0.0, 0.0, shadowK * soft * smoothstep(1.0, 16.0, vZ));
    return;
  }
  float sf = bent(vA, tGF, gutter.x);
  float tx = side > 0.0 ? sf : 1.0 - sf;
  // (how far this paper is down in the binding's hollow, from how high it is over the page; and how
  // far out from the spine it lies: on the side it is over, bent as the page there)
  float down = exp(-max(vZ, 0.0) / HOLLOW);
  float away = abs(vX), at = (vX >= 0.0 ? bentBy(away / wide, tGF, gutter.x, 1.0) : bentBy(away / wide, tGB, gutter.y, 1.0)) * wide;
  // (a leaf between the first and the last of several turned together: its paper, its worn edge
  // darker, a line in the fan of edges)
  vec4 pl = vec4(mix(edgeC, paper, smoothstep(0.0, 2.2, vEd)) / 255.0, 1.0);
  vec4 c;
  if (gl_FrontFacing) {
    c = plainF > 0.5 ? pl : faceAt(tF, tx, shiftF);
    c.rgb = settled(c, plainF > 0.5 ? 1e4 : sf * wide, at, down);
    c.rgb *= clamp(vSF, 0.3, 1.12);
  } else {
    float sb = bent(vA, tGB, gutter.y);
    c = plainB > 0.5 ? pl : faceAt(tB, side > 0.0 ? 1.0 - sb : sb, shiftB);
    c.rgb = settled(c, plainB > 0.5 ? 1e4 : sb * wide, at, down);
    // (nothing of the other face comes through: thick book paper is opaque)
    c.rgb *= clamp(vSB, 0.3, 1.12);
  }
  // (the sheets' own shade — the gutter's, what stands near — comes onto the leaf only as it all but
  // lies there: at the measure of the print's own band, 13 px up, a quarter of it still ran across
  // the leaf where the spine lay under it, as if seen through)
  // (the edge of the sheet, in the air: a line as thick as the paper, darker than its face, so that
  // the leaf is told from the page under it by its outline as well as its print)
  c.rgb *= 1.0 - 0.2 * (1.0 - smoothstep(0.0, 1.7, min(vEd, vEy))) * smoothstep(0.3, 3.0, vZ);
  gl_FragColor = vec4(shone(min(c.rgb, vec3(c.a)), c.a, exp(-max(vZ, 0.0) / (HOLLOW * 0.55))), c.a);
}`;
  // the shadow the lifted leaf casts on what lies flat under it: from each point there towards the
  // light (the lamp's bulb; without it, the room's light from above left, wide as a window), past
  // the leaf as it bends — round its cylinder, flat back on top of it — soft by as much as the
  // light is wide, seen from there (its silhouette round the roll too, not only its edges)
  const CVS = `
attribute vec2 a;
uniform float zmax;
void main() { gl_Position = vec4(a * 2.0 - 1.0, -0.4 / zmax, 1.0); }`;
  const ROOM = [-0.30, -0.40, 0.866];           // the room's light (VS L0), and its half-width: ~20°
  const ROOM_R = 0.35, ROOM_D = 1000, AO_W = '1.0', AO_L = '0.8';
  const CFS = `
precision highp float;
uniform vec2 size, origin, canvas;
uniform vec3 fold;
uniform float side, dep, dpr, high, dark, fade;
//LAMP
const float PI = 3.14159265;
float inside(vec2 p, float s) {
  return smoothstep(-s, s, p.x) * smoothstep(-s, s, size.x - p.x) * smoothstep(-s, s, p.y) * smoothstep(-s, s, size.y - p.y);
}
void main() {
  vec2 c = vec2(gl_FragCoord.x, high - gl_FragCoord.y) / dpr;      // the canvas's px
  vec2 q = vec2(side * (c.x - origin.x), c.y - origin.y);          // the leaf's, on the page
  bool lit = lampS.w > 0.5;
  vec3 D; float rs;                                                // towards the light, and its radius
  if (lit) { D = vec3(side * (lampS.x - canvas.x - origin.x) - q.x, lampS.y - canvas.y - origin.y - q.y, lampS.z); rs = lampR; }
  else { D = vec3(side * ${ROOM[0].toFixed(3)}, ${ROOM[1].toFixed(3)}, ${ROOM[2].toFixed(3)}) * ${ROOM_D}.0; rs = ${(ROOM_R * ROOM_D).toFixed(1)}; }
  vec2 n = vec2(cos(fold.y), sin(fold.y));
  float u0 = dot(q - vec2(fold.x, size.y), n), du = dot(D.xy, n);
  // (the roll's axis fold.z up; its outer circle Rc: the top leaf's, or of several turned
  // together the last one's, dep further out)
  float R0 = fold.z, Rc = R0 + dep, occ = 0.0;
  // (where the leaf itself rises from the page it is what is seen, not the page under it: just off
  // the fold, too low for the depth test to tell it from the page, it was shaded as if it lay
  // under itself, a hard grey strip along the fold)
  float bare = 1.0;
  if (u0 > 0.0 && u0 < Rc) bare = 1.0 - inside(q + (asin(u0 / Rc) * Rc - u0) * n, 0.75);
  if (bare < 0.002) discard;
  // the leaf come round, flat on top: the top leaf's (reaching furthest) and the outer one's
  for (int i = 0; i < 2; i++) {
    float R = i == 0 ? R0 : Rc, t = (R0 + R) / D.z;
    if (t > 0.0 && t < 1.0) {
      float u = u0 + t * du;
      if (u <= 0.0) occ = max(occ, inside(q + t * D.xy + (PI * R - 2.0 * u) * n, max(rs * t, 0.75)));
    }
  }
  // the air between: a leaf a little above the page shades it all round its edge whichever way the
  // light falls (the room's light is wide, and what is not the lamp's is skylight): a soft band as
  // wide as the leaf is high, gone as it touches. (Only the light's own shadow went as the roll
  // shrank, while the leaf still had a tenth of its way to go and slid over the page with nothing
  // under it: it looked laid on the page, as if it were see-through)
  float ao = 0.0;
  if (u0 <= 0.0) {
    float hz = R0 + Rc, up = smoothstep(0.0, 2.5, hz);
    vec2 pl = q + (PI * Rc - 2.0 * u0) * n;
    // (wide and faint, and a thin dark line at the edge itself: the gap between leaf and page)
    ao = (${AO_W} * inside(pl, max(2.0 * hz, 1.0)) + ${AO_L} * inside(pl, max(0.3 * hz, 0.6))) * up;
  }
  // the roll: the half circle (out from the fold, up) = (Rc sin th, R0 - Rc cos th), the ray past
  // or through it (twice); the leaf's point there is th * Rc along it
  float A = du * du + D.z * D.z, tm = (R0 * D.z - u0 * du) / A;
  float dm = length(vec2(u0 + tm * du, tm * D.z - R0));
  float s = max(rs * clamp(tm, 0.0, 1.0), 0.75), near = smoothstep(-s, s, Rc - dm);
  if (near > 0.0) {
    float h = sqrt(max(Rc * Rc - dm * dm, 0.0) / A), hit = 0.0;
    for (int i = 0; i < 2; i++) {
      float t = i == 0 ? tm - h : tm + h, u = u0 + t * du, z = t * D.z;
      if (t > 0.0 && t < 1.0 && u >= 0.0) hit = max(hit, inside(q + t * D.xy + (atan(u, R0 - z) * Rc - u) * n, max(rs * t, 0.75)));
    }
    occ = max(occ, near * hit);
  }
  // (under the lamp: its own light taken away, the room's left, as on the table: lampTable)
  float k = dark;
  if (lit) {
    vec3 luma = vec3(0.299, 0.587, 0.114), m = lampLight(vec3(canvas + c, 0.0), vec3(0.0, 0.0, 1.0), 1.0);
    k = 1.0 - dot(lampRoom(), luma) / max(dot(m, luma), 1e-3);
  }
  float al = max(occ * k * fade, min(ao * k * 1.25, 0.5)) * bare;
  if (al < 0.002) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, al);
}`;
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
    const gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: true, stencil: false, preserveDrawingBuffer: false });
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
      const lamp = window.Lamp?.GLSL || 'uniform vec4 lampS; uniform float lampR; vec3 lampRoom() { return vec3(1.0); } vec3 lampLight(vec3 p, vec3 n, float v) { return vec3(1.0); }';
      const leaf = prog(VS.replace('//LAMP', lamp), FS), shadow = prog(SVS, SFS), cast = prog(CVS, CFS.replace('//LAMP', lamp));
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
    // (used again: the last to go. Kept in the order they came, the face a turn was about to take —
    // warmed long before — was thrown out as its back came in, and drawn from a texture deleted)
    if (t) { g.tx.delete(bm); g.tx.set(bm, t); return t; }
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
    if (g.primed || !sheet || (g.c.isConnected && g.c.style.visibility !== 'hidden')) return;
    const sc = place(g, Zoom.rect(sheet), 1);
    if (sc) { render(g, sc, 1, t, t, .4); g.primed = true; }
  }

  // Physical page-turn pacing (docs/design.md §2.4): slow finger pick-up from zero speed,
  // smooth gravity-assisted arc across the spine (low peak speed so the eye tracks every frame
  // without motion-ghosting), and air-cushion settle down to zero speed.
  const PACE_N = 1024;
  const PACE_LUT = (() => {
    const a = new Float64Array(PACE_N + 1);
    const vel = (t) => Math.sin(Math.PI * t) ** 0.68 * (0.82 + 0.36 * t);
    let sum = 0;
    for (let i = 1; i <= PACE_N; i++) {
      const t0 = (i - 1) / PACE_N, t1 = i / PACE_N;
      sum += 0.5 * (vel(t0) + vel(t1)) / PACE_N;
      a[i] = sum;
    }
    for (let i = 0; i <= PACE_N; i++) a[i] /= sum;
    a[0] = 0; a[PACE_N] = 1;
    return a;
  })();
  function paceAt(t) {
    const u = Math.max(0, Math.min(1, t)) * PACE_N;
    const i = Math.min(PACE_N - 1, u | 0), f = u - i;
    return PACE_LUT[i] + (PACE_LUT[i + 1] - PACE_LUT[i]) * f;
  }
  // where the bend is at time t: [x of its start on the bottom edge, its slant, the radius]
  function foldAt(t, w, h) {
    const ee = paceAt(t);
    const x = w * (1 - ee);
    const slant = .5 * (1 - ee) ** .9 * Math.min(1, 1.4 * w / h);
    // (lift grows smoothly off the corner, peaks in mid-air, and flattens cleanly on an air cushion
    // over the final 18% so the leaf never snaps down creased)
    const R = w * .092 * Math.sin(Math.PI * ee) ** .48 * Math.min(1, (1 - ee) / .18);
    return [x, slant, R];
  }

  // Several leaves turned together (the page list), N of them, each tau thick: a bundle. Stiffer than
  // one leaf (loose leaves, each bending on its own: N times as stiff), it rolls on a wider roll and
  // turns more slowly; its leaves lie tau apart on concentric circles round one axis (VS, dep). As it
  // comes down the roll flattens and the bundle settles onto the stack, its leaves together again
  // (g: their spacing, gone to 0 as the roll goes: the leaf on top lands where the page is).
  // At most LEAVES drawn, each standing for N/LEAVES of them, as thick.
  const LEAVES = 24;
  const duration = (n = 1) => GLDUR * (1 + .15 * Math.log2(Math.max(1, n)));
  // RIFFLE leaves and more (turned as one bundle, forty looked like one thick card): not together
  // but let go by the thumb one after another, a fan of them in the air; B.M drawn, each EACH ms
  // from its stack to the other, the next following. Each, at time t: u of its way, the angle at
  // the spine and at the fore edge (both only ever greater for the one that went first, at every
  // point along it: they never cross)
  const RIFFLE = 10, EACH = 640;
  const riffleCount = (n) => Math.min(16, Math.max(8, Math.round(5 + Math.sqrt(n) * 1.4)));
  function riffleAt(t, B) {
    const T = Math.max(0, Math.min(1, t)) * B.dur, step = (B.dur - EACH) / (B.M - 1);
    return Array.from({ length: B.M }, (_, j) => {
      let u = Math.max(0, Math.min(1, (T - j * step) / EACH));
      if (u > .9999) u = 1;
      const p = paceAt(u);
      return { u, at: Math.PI * p, end: Math.PI * p ** 1.9 };
    });
  }
  function bundleAt(t, w, h, B) {
    const f = foldAt(t, w, h);
    if (!B || B.M < 2) return { f, g: 0, d: 0 };
    const stiff = 1 + .6 * Math.min(1, B.N * B.tau / (w * .04));
    const R = f[2] * stiff, x = Math.min(1, R / (w * .03)), g = x * x * (3 - 2 * x);
    return { f: [f[0], f[1], R], g, d: B.tauR * g };
  }
  // where a point (px, py) of the leaf dep under the top one is, at fold f: the vertex shader's own
  // sums (for tests: the bundle measured as it is drawn)
  function leafPt(px, py, f, dep, h) {
    const [fx, sl, R0] = f, nx = Math.cos(sl), ny = Math.sin(sl), R = R0 + dep;
    const u = (px - fx) * nx + (py - h) * ny;
    if (u <= 0) return [px, py, -dep];
    if (R < .05) return [px - 2 * u * nx, py - 2 * u * ny, .05 + dep];
    const k = u < Math.PI * R ? -u + R * Math.sin(u / R) : -u - (u - Math.PI * R);
    return [px + k * nx, py + k * ny, u < Math.PI * R ? R0 - R * Math.cos(u / R) : R0 + R];
  }
  // The bundle measured (localStorage.bkProbe: window.__curlLog), along three lines across the
  // leaves (head, middle, foot): a leaf drawn longer or shorter than it is (paper does not stretch),
  // two leaves nearer than their spacing (one through the other), the edges not stepping back in
  // order by π·tau a leaf as they come round, a leaf below where it lay.
  const CPROBE = (() => { try { return localStorage.getItem('bkProbe') === '1'; } catch { return false; } })();
  function measure(t, w, h, B, bt) {
    const { f, g, d } = bt, M = B.M, S = 120, out = { t: +t.toFixed(4), g: +g.toFixed(3), R: +f[2].toFixed(2), d: +d.toFixed(3), M, N: B.N };
    let stretch = 0, gap = Infinity, below = 0, stag = 0, order = 0;
    const nx = Math.cos(f[1]), ny = Math.sin(f[1]);
    for (const [row, py] of [h * .02, h * .5, h * .98].entries()) {
      const L = [];
      for (let j = 0; j < M; j++) {
        const P = [];
        for (let i = 0; i <= S; i++) P.push(leafPt(w * i / S, py, f, j * d, h));
        // (its length along a finer line: a coarse one cuts across a tight roll)
        let len = 0, a = leafPt(0, py, f, j * d, h);
        for (let i = 1; i <= 8 * S; i++) { const b = leafPt(w * i / (8 * S), py, f, j * d, h); len += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); a = b; }
        stretch = Math.max(stretch, Math.abs(len / w - 1));
        for (const q of P) below = Math.max(below, -j * d - q[2]);
        L.push(P);
      }
      if (d > .02 && row === 1) for (let j = 0; j + 1 < M; j++) {
        // (each point of the leaf below from the nearest point of the one above, as a part of their spacing)
        const A = L[j], Bq = L[j + 1];
        for (let i = 0; i <= S; i += 2) {
          let m = Infinity;
          for (let k = 1; k <= S; k++) {
            const a = A[k - 1], b = A[k], ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [Bq[i][0] - a[0], Bq[i][1] - a[1], Bq[i][2] - a[2]];
            const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2, s_ = l2 ? Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2)) : 0;
            m = Math.min(m, Math.hypot(ap[0] - s_ * ab[0], ap[1] - s_ * ab[1], ap[2] - s_ * ab[2]));
          }
          gap = Math.min(gap, m / d);
        }
      }
      // the edges (the leaves' far ends) once all of them have come round: each π·d further back
      const ends = L.map((P) => P[S]), u0 = (w - f[0]) * nx + (py - h) * ny;
      if (d > .02 && u0 > Math.PI * (f[2] + (M - 1) * d)) {
        for (let j = 1; j < M; j++) {
          const e = (ends[j][0] - ends[0][0]) * nx + (ends[j][1] - ends[0][1]) * ny;
          stag = Math.max(stag, Math.abs(e - Math.PI * j * d));
          if ((ends[j][0] - ends[j - 1][0]) * nx + (ends[j][1] - ends[j - 1][1]) * ny < -.01) order++;
        }
      }
    }
    Object.assign(out, { stretch: +(stretch * 100).toFixed(3), gap: gap === Infinity ? null : +gap.toFixed(3), below: +below.toFixed(3), stag: +stag.toFixed(3), order });
    return out;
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
    const on = litBy(sheets()), above = on.room || on.star;
    const [cl, ct] = above ? [x0, y0] : Zoom.fixed(x0, y0);  // (zoomed, main holds the canvas)
    Object.assign(c.style, { left: `${cl}px`, top: `${ct}px`, width: `${cw}px`, height: `${ch}px` });
    c.classList.toggle('lit', above);
    zoomedAs(c, x0, y0);
    gl.viewport(0, 0, W, H);
    return { w, h, cw, ch, x0, y0, origin: [spine - x0, lr.top - y0], eye: [spine - x0, lr.top - y0 + h / 2] };
  }

  // a canvas over the sheets zooms as they do (zoom.js), about the window's corner as they do
  function zoomedAs(c, x0, y0) {
    const z = c.classList.contains('lit') ? document.getElementById('roomLight')?.style.transform || document.getElementById('starShade')?.style.transform || '' : '';
    if (c.style.transform !== z) { c.style.transformOrigin = z ? `${-x0}px ${-y0}px` : ''; c.style.transform = z; }
  }

  // the lamp's light (lamp.js) for a program, its canvas at (x0, y0) in the window
  const LAMP_OFF = { lampS: [0, 0, 1, 0] };
  function lampTo(gl, u, x0, y0) {
    const L = window.Lamp, v = L?.vals() || LAMP_OFF;
    if (L) L.setUniforms(gl, u, v); else gl.uniform4f(u.lampS, ...v.lampS);
    if (u.canvas) gl.uniform2f(u.canvas, x0, y0);
  }

  // the colour of the gutter's band (style.css, .sheet::after) as the theme shows it: through the
  // sheet's own filter (--sheet-filter, dim or inverted), which is linear, so the band filtered lies
  // on the page filtered as it lies on it unfiltered; and whether the crease is drawn (light and dim)
  const BAND = [40, 24, 6];
  function gutterLook() {
    const f = getComputedStyle(document.body).getPropertyValue('--sheet-filter').trim() || 'none';
    const x = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    if (f !== 'none' && 'filter' in x) x.filter = f;
    x.fillStyle = `rgb(${BAND})`; x.fillRect(0, 0, 1, 1);
    const d = x.getImageData(0, 0, 1, 1).data;
    return { tint: [d[0] / 255, d[1] / 255, d[2] / 255], crease: document.body.matches('.theme-light, .theme-dim') ? 1 : 0 };
  }

  // a page's gutter as the reader shows it (book.js bendLook; app.js bookWarp): for each device
  // column out from the spine, from how many device px further out the page's point shown in it is
  // drawn. 16 bits, red the high byte; offset 32768
  function gutterTex(g, k, side) {
    const { gl } = g, m = side.dev(devicePixelRatio || 1), N = m.length;
    g.gt = g.gt || [g.tex(), g.tex()];
    const px = new Uint8Array(N * 4);
    for (let c = 0; c < N; c++) {
      const v = 32768 + m[c];
      px.set([v >> 8, v & 255, 0, 255], c * 4);
    }
    gl.bindTexture(gl.TEXTURE_2D, g.gt[k]);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { tex: g.gt[k], N };
  }

  // where on the canvas the leaf's shadow can fall: the leaf's lifted points (its outline, and the
  // roll's across it) and where the light carries them, and as wide again as it is soft
  function castBox(f, w, h, deep, { origin, side, x0, y0 }, lamp) {
    const lit = lamp?.lampS[3], S = lit ? [side * (lamp.lampS[0] - x0 - origin[0]), lamp.lampS[1] - y0 - origin[1], lamp.lampS[2]] : null;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    let high = 0;
    const take = (x, y) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
    // (down the page in steps: a corner lifting is a small triangle at the foot, none of it at the
    // middle's height)
    for (const dep of deep > 0 ? [0, deep] : [0]) {
      for (let i = 0; i <= 64; i++) for (let j = 0; j <= 16; j++) {
        const [x, y, z] = leafPt(w * i / 64, h * j / 16, f, dep, h);
        if (z <= .3) continue;
        high = Math.max(high, z);
        take(x, y);
        if (lit) { const k = S[2] / Math.max(1, S[2] - z); take(S[0] + (x - S[0]) * k, S[1] + (y - S[1]) * k); }
        else take(x - z * side * ROOM[0] / ROOM[2], y - z * ROOM[1] / ROOM[2]);
      }
    }
    if (!high) return null;
    // (as soft as the light makes it; and the shade of the air between, as wide as twice the leaf is
    // high, 2R + deep: CFS. Short of that the shadow was cut off along the box's sides, a dim
    // rectangle at the foot as a corner lifted)
    const pad = 8 + Math.max(2 * (lit ? lamp.lampR * Math.min(1, high / S[2]) : ROOM_R * high / ROOM[2]), 2 * (2 * f[2] + deep));
    const X = (x) => origin[0] + side * x;
    return [Math.min(X(box[0]), X(box[2])) - pad, origin[1] + box[1] - pad, Math.max(X(box[0]), X(box[2])) + pad, origin[1] + box[3] + pad];
  }

  // the reader's light sheets as textures, and where they and the leaf's canvas lie; taken again only
  // when a sheet is drawn anew (its data-v) or the canvas moves
  const SHEETS = ['roomLight', 'roomShine', 'starShade', 'starLight'];
  const sheets = () => SHEETS.map((id) => { const b = document.getElementById(id); return b && !b.hidden ? b.firstElementChild : null; });
  // (the stars' pair without the room's: only where the lamp's own sheet is not also to lie on the leaf)
  const litBy = (c) => ({ room: !!(c[0] && c[1]), star: !!(c[2] && c[3]) && (!!(c[0] && c[1]) || !window.Lamp?.on?.()) });
  function lightTo(g, sc) {
    const { gl, c } = g, cv = sheets(), on = litBy(cv);
    if (!on.room && !on.star) { g.light = null; return; }
    const k = c.getBoundingClientRect(), rects = cv.map((e) => e?.getBoundingClientRect());
    const key = JSON.stringify([k.x, k.y, k.width, k.height, c.width, c.height, cv.map((e, i) => e && [e.dataset.v, rects[i].x, rects[i].y, rects[i].width, rects[i].height])]);
    if (g.light?.key === key) return;
    g.lt = g.lt || SHEETS.map(() => g.tex());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    cv.forEach((e, i) => {
      if (!e || !(i < 2 ? on.room : on.star)) return;
      gl.activeTexture(gl.TEXTURE4 + i); gl.bindTexture(gl.TEXTURE_2D, g.lt[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, e);
    });
    const at = (r) => [r.x, r.y, r.width, r.height], s = k.width / sc.cw;
    g.light = { key, room: on.room ? at(rects[0]) : [0, 0, 0, 0], star: on.star ? at(rects[2]) : [0, 0, 0, 0],
      onWin: [k.x, k.y, k.width / c.width, c.height],
      leafAt: [k.x + sc.origin[0] * s, sc.w * s, k.y + sc.origin[1] * s, k.y + (sc.origin[1] + sc.h) * s] };
  }

  function render(g, { w, h, cw, ch, origin, eye, x0 = 0, y0 = 0 }, m, tF, tB, t, B = null, gutter = null) {
    const { gl, c } = g;
    const fan = B?.riffle ? riffleAt(t, B) : null;
    const bt = bundleAt(t, w, h, fan ? null : B), f = bt.f;
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // the shadow on the page uncovered
    const S = g.shadow;
    gl.useProgram(S.p); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.qb); gl.enableVertexAttribArray(S.a); gl.vertexAttribPointer(S.a, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(S.u.size, w, h); gl.uniform2f(S.u.origin, ...origin); gl.uniform2f(S.u.view, cw, ch);
    gl.uniform1f(S.u.side, m); gl.uniform3f(S.u.fold, ...f);
    // (under the lamp only the room's light is held back there: the lamp's own shadow is cast below)
    const lamp = window.Lamp?.vals();
    gl.uniform1f(S.u.dark, .22 * Math.min(1, f[2] / (w * .04)) * (lamp?.lampS[3] ? .5 : 1));
    if (!fan) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // the leaf
    const P = g.leaf;
    gl.useProgram(P.p); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.frontFace(m > 0 ? gl.CW : gl.CCW);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.vb); gl.enableVertexAttribArray(P.a); gl.vertexAttribPointer(P.a, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib);
    gl.uniform2f(P.u.size, w, h); gl.uniform2f(P.u.origin, ...origin); gl.uniform2f(P.u.view, cw, ch);
    gl.uniform2f(P.u.eye, ...eye); gl.uniform3f(P.u.fold, ...f); gl.uniform1f(P.u.side, m);
    lampTo(gl, P.u, x0, y0);
    gl.uniform1f(P.u.dist, h * 3); gl.uniform1f(P.u.zmax, w * 2);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tF); gl.uniform1i(P.u.tF, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tB); gl.uniform1i(P.u.tB, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, gutter ? gutter[0].tex : tF); gl.uniform1i(P.u.tGF, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, gutter ? gutter[1].tex : tF); gl.uniform1i(P.u.tGB, 3);
    gl.uniform2f(P.u.gutter, gutter ? gutter[0].N : 0, gutter ? gutter[1].N : 0);
    const L = g.light;
    ['tRm', 'tRd', 'tSm', 'tSd'].forEach((name, i) => { gl.activeTexture(gl.TEXTURE4 + i); gl.bindTexture(gl.TEXTURE_2D, L && g.lt?.[i] ? g.lt[i] : tF); gl.uniform1i(P.u[name], 4 + i); });
    gl.uniform4f(P.u.rRoom, ...(L?.room || [0, 0, 0, 0])); gl.uniform4f(P.u.rStar, ...(L?.star || [0, 0, 0, 0]));
    gl.uniform4f(P.u.onWin, ...(L?.onWin || [0, 0, 1, 0])); gl.uniform4f(P.u.leafAt, ...(L?.leafAt || [0, 1, 0, 1]));
    gl.uniform1f(P.u.wide, w); gl.uniform1f(P.u.dpr, devicePixelRatio || 1);
    const look = g.look || { tint: BAND.map((v) => v / 255), crease: 1 };
    gl.uniform3f(P.u.tintD, ...look.tint); gl.uniform1f(P.u.crease, look.crease);
    // one leaf, or the leaves of a bundle: the top one's front is the page turned from, the last
    // one's back the page turned to. (Drawn so that, where two lie as one (g 0: lifting, landing),
    // the one seen is drawn last: the top leaf as it lifts, the last as it lands)
    gl.uniform4f(P.u.flap, 0, 0, 0, 0); gl.uniform1f(P.u.shadowK, 0); gl.uniform3f(P.u.shiftF, 0, 0, 0); gl.uniform3f(P.u.shiftB, 0, 0, 0);
    // (whole pages stand up: seen from as near as a roll's perspective is reckoned, they grew past
    // the window's foot)
    if (fan) { gl.uniform1f(P.u.dist, h * 8); return riffle(g, P, B, fan); }
    const M = B?.M || 1;
    for (let i = 0; i < M; i++) {
      const j = t < .5 ? M - 1 - i : i;
      gl.uniform1f(P.u.dep, j * bt.d);
      gl.uniform1f(P.u.plainF, j > 0 ? 1 : 0); gl.uniform1f(P.u.plainB, j < M - 1 ? 1 : 0);
      const tn = M > 1 ? B.tones[j] : null;
      gl.uniform3f(P.u.paper, ...(tn?.paper || [240, 232, 214])); gl.uniform3f(P.u.edgeC, ...(tn?.edge || [200, 188, 165]));
      gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
    }
    // its shadow, on the page under it and on itself where it lies flat (only where it can fall)
    const C = g.cast, deep = bt.d * (M - 1), box = castBox(f, w, h, deep, { origin, side: m, x0, y0 }, lamp);
    if (box) {
      const dpr = c.width / cw, ch_ = c.height;
      const bx = Math.max(0, Math.floor(box[0] * dpr)), by = Math.max(0, Math.floor(box[1] * dpr));
      const ex = Math.min(c.width, Math.ceil(box[2] * dpr)), ey = Math.min(ch_, Math.ceil(box[3] * dpr));
      if (ex > bx && ey > by) {
        gl.useProgram(C.p); gl.depthMask(false);
        gl.enable(gl.SCISSOR_TEST); gl.scissor(bx, ch_ - ey, ex - bx, ey - by);
        gl.bindBuffer(gl.ARRAY_BUFFER, g.qb); gl.enableVertexAttribArray(C.a); gl.vertexAttribPointer(C.a, 2, gl.FLOAT, false, 0, 0);
        gl.uniform2f(C.u.size, w, h); gl.uniform2f(C.u.origin, ...origin);
        gl.uniform3f(C.u.fold, ...f); gl.uniform1f(C.u.side, m); gl.uniform1f(C.u.dep, deep);
        gl.uniform1f(C.u.zmax, w * 2); gl.uniform1f(C.u.dpr, dpr); gl.uniform1f(C.u.high, ch_);
        lampTo(gl, C.u, x0, y0);
        // (as the leaf comes down its shadow goes: a leaf a pixel off the page cast a full shadow a
        // pixel off its edge, which shimmered by the spine in the last frames)
        const up = Math.min(1, Math.max(0, f[2] / 1.5));
        gl.uniform1f(C.u.fade, up * up * (3 - 2 * up)); gl.uniform1f(C.u.dark, .5);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disable(gl.SCISSOR_TEST); gl.depthMask(true);
      }
    }
    return bt;
  }

  // where a face can be cut between its lines: of its rows with no print on them (each run's middle,
  // parts of its height), the first below the head, the last above the foot, and those well between;
  // none such (a picture over the page): null
  function bodyGaps(bm) {
    try {
      const W = 240, H = 480, x = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
      x.drawImage(bm, 0, 0, W, H);
      const w = Math.round(W * .84), d = x.getImageData(Math.round(W * .08), 0, w, H).data, runs = [];
      const lum = new Float32Array(w);
      for (let j = 0, from = -1; j <= H; j++) {
        let blank = false;
        if (j < H) {
          let mean = 0;
          for (let i = 0, k = j * w * 4; i < w; i++, k += 4) mean += (lum[i] = d[k] * .3 + d[k + 1] * .6 + d[k + 2] * .1);
          mean /= w;
          blank = lum.every((v) => Math.abs(v - mean) < 38);
        }
        if (blank && from < 0) from = j;
        else if (!blank && from >= 0) { if (j - from >= 2) runs.push((from + j) / 2 / H); from = -1; }
      }
      const top = runs.find((v) => v > .11), foot = runs.filter((v) => v < .92).pop();
      const cuts = runs.filter((v) => v > top + .1 && v < foot - .1);
      return cuts.length ? { top, foot, cuts } : null;
    } catch { return null; }
  }

  // the leaves riffled: those lying (only the top one of each side seen), the shadows of those in
  // the air on them and on the pages, then those. off, on: how much of them has left the one stack
  // and come to the other
  function riffle(g, P, B, fan) {
    const { gl } = g, M = fan.length;
    gl.uniform1f(P.u.dep, 0); gl.uniform1f(P.u.plainF, 0); gl.uniform1f(P.u.plainB, 0);
    const one = (j) => {
      const l = fan[j];
      gl.uniform4f(P.u.flap, l.at, l.end, (l.u < .5 ? -j : j - (M - 1)) * .2, 1);
      const by = (q, n) => (q ? [q.top, q.foot, q.cuts[Math.floor(((n * .618) % 1) * q.cuts.length)] - q.top] : [0, 0, 0]);
      gl.uniform3f(P.u.shiftF, ...(j > 0 ? by(B.gapsF, j) : [0, 0, 0]));
      gl.uniform3f(P.u.shiftB, ...(j < M - 1 ? by(B.gapsB, j + 3) : [0, 0, 0]));
      gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
    };
    const waiting = fan.findIndex((l) => l.u <= 0), landed = fan.reduce((a, l, j) => (l.u >= 1 ? j : a), -1);
    const air = fan.map((l, j) => j).filter((j) => fan[j].u > 0 && fan[j].u < 1);
    if (waiting >= 0) one(waiting);
    if (landed >= 0) one(landed);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    gl.uniform1f(P.u.shadowK, .14);
    for (const j of air) one(j);
    gl.uniform1f(P.u.shadowK, 0);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    for (const j of air) one(j);
    const mean = (f) => fan.reduce((a, l) => a + Math.max(0, Math.min(1, f(l.u))), 0) / M;
    return { off: mean((u) => u * 3), on: mean((u) => (u - .8) / .2), g: 0, d: 0 };
  }

  function glTurn(leaf, back, dir, done, faces, opts = {}) {
    const g = glSetup();
    if (!g) return null;
    const N = Math.max(1, opts.n || 1), many = N >= RIFFLE, M = many ? riffleCount(N) : Math.min(N, LEAVES), DUR = duration(N);
    // (the leaves drawn, each for N/M of them: the j-th as thick as they are together, with the tones
    // of the first of them)
    const B = M > 1 ? { N, M, riffle: many, dur: DUR, tau: opts.tau || 0, tauR: (opts.tau || 0) * N / M,
      tones: Array.from({ length: M }, (_, j) => { try { return opts.tone?.(Math.round(j * (N - 1) / (M - 1))) || null; } catch { return null; } }) } : null;

    const m = dir > 0 ? 1 : -1, lr = Zoom.rect(leaf), dpr = devicePixelRatio;
    if (Math.abs(faces.front.width - lr.width * dpr) > 2 || Math.abs(faces.back.width - lr.width * dpr) > 2) return null;  // not this size
    const sc = place(g, lr, m);
    if (!sc) return null;
    if (B?.riffle) { B.gapsF = bodyGaps(faces.front); B.gapsB = bodyGaps(faces.back); }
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
    // (the canvas stays in the page between turns, hidden: put in and taken out at every turn, the
    // page's layers were made anew as a turn began, and a frame went by with part of the window
    // not drawn: the stack by the page gone, the table's edge white)
    const home = c.classList.contains('lit') ? document.body : leaf.closest('main') || document.body;
    if (c.parentNode !== home) home.append(c);
    c.style.visibility = '';
    g.look = gutterLook();
    const tF = texOf(g, faces.front), tB = texOf(g, faces.back);
    // (the gutter of the page it leaves and of the one it comes to, as the reader shows them)
    let gu = null;
    if (opts.gutter?.front && opts.gutter?.back) { g.gl.activeTexture(g.gl.TEXTURE0); gu = [gutterTex(g, 0, opts.gutter.front), gutterTex(g, 1, opts.gutter.back)]; }
    const draw = (t) => { zoomedAs(c, sc.x0, sc.y0); lightTo(g, sc); return render(g, sc, m, tF, tB, t, B, gu); };
    g.light = null;
    const log = CPROBE ? (window.__curlLog ||= []) : null;
    log?.push({ ev: 'start', t: Date.now() / 1000, N, M, dur: DUR, tau: B?.tau ?? 0, riffle: many });
    let nf = 0;
    // The picture comes up over the leaf only once it has been drawn where the canvas now is, two
    // frames on: moved to the other side for a turn the other way, the canvas showed the last turn's
    // picture there a frame (over the stack by the page). Till then it is drawn unseen, the leaf
    // itself there as it was. Then the picture lies where the leaf is, the same to the pixel, and the
    // leaf and its back go
    // (all but transparent, not quite: a canvas the browser need not show, it did not take its new
    // picture either, and showed the old one when it came up)
    c.style.opacity = '0.002';
    draw(0);
    let shown = false;
    const show = () => {
      shown = true;
      draw(0);
      c.style.opacity = '';
      leaf.style.visibility = 'hidden';
      back.style.visibility = 'hidden';
    };
    let over = false, t0 = 0, raf = 0, held = 0, last = 0;
    // landed, the picture fades off the page beneath it, the same to the pixel where the browser
    // draws text as the one that took the picture; in another browser (another version, colour
    // space, GPU) the text is a hair off, and swapped at once it twitched as the leaf lay down
    function finish(landed) {
      if (over) return;
      over = true;
      log?.push({ ev: 'end', t: Date.now() / 1000, landed: landed === true, ran: t0 ? performance.now() - t0 : 0 });
      cancelAnimationFrame(raf);
      back.style.visibility = leaf.style.visibility = '';
      done();
      if (landed !== true || !shown) { c.style.visibility = 'hidden'; c.style.opacity = ''; return; }
      c.style.transition = `opacity ${FADE}ms ease-out`;
      c.style.opacity = '0';
      g.fading = setTimeout(() => { c.style.visibility = 'hidden'; c.style.transition = c.style.opacity = ''; }, FADE + 40);
    }
    const tick = (now) => {
      if (over) return;
      if (!shown) { if (held >= 2) show(); else draw(0); }
      // the clock starts once frames come on time again (at least two on, at most six): the first
      // frames with the canvas up are slow, the pages uncovered drawn for the first time, and the
      // leaf, not moving yet, does not jump for them
      const late = last && now - last > 22;
      last = now;
      if (!t0 && held < 6 && (held < 2 || late)) { held++; raf = requestAnimationFrame(tick); return; }
      if (!t0) t0 = now;
      const t = window.__curlT ?? Math.min(1, (now - t0) / DUR);       // (__curlT: held at a moment, for tests)
      const bt = draw(t);
      // (how far the leaves are off the stack they leave, and down on the one they come to: the
      // reader's stacks beside the pages follow them, app.js bookTurn)
      opts.frame?.(t, bt.off ?? Math.min(1, t / .22), bt.on ?? (t > .5 ? 1 - bt.g : 0));
      if (log && B && !B.riffle && (nf++ % 2 === 0 || t >= 1)) log.push({ ...measure(t, sc.w, sc.h, B, bt), wall: Date.now() / 1000 });
      if (t < 1) raf = requestAnimationFrame(tick);
      else raf = requestAnimationFrame(() => finish(true));    // the last picture is the back, where it lies: swapped a frame on
    };
    raf = requestAnimationFrame(tick);
    return finish;
  }

  function book(leaf, back, dir, done, faces, opts = {}) {
    if (faces?.front && faces?.back) { const f = glTurn(leaf, back, dir, done, faces, opts); if (f) return f; }
    if (CPROBE) (window.__curlLog ||= []).push({ ev: 'flat', t: Date.now() / 1000, why: !faces?.front ? 'front' : !faces?.back ? 'back' : 'size' });
    opts.frame?.(1, 1, 1);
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

  return { turn, book, bookFrames, foldAt, warm, duration, bundleAt, leafPt, measure, riffleAt, riffleCount };
})();
