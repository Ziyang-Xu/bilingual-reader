// The globe by the window (地球仪): the world as it was printed at Gotha in 1891 (Stieler's Hand-Atlas, plate 5), on a ball in an old stand
// (tools/study_assets/build_globe.py). It turns on its poles, and the brass meridian slides round in the horizon's notches, as on any such globe: between
// the two every place can be brought before one's eyes.
//
// Its own frame: metres, Y up, the ball's middle at 0, +Z towards who looks at it, the pole in the plane of X and Y. Skin: Greenwich in the middle.
import * as THREE from './vendor/three.module.js';
import { loadPbrTex, makePbrMat } from './pbr_mat.js?v=1798115315';

const RADIUS = .15, REST = 11.8;                          // (m; degrees: how far the pole of the scan stands from upright, build_globe.py)
export const SIZE = .86, FOOT = 263;                       // (of the model; mm: from its feet to the ball's middle, at size 1)
const D = Math.PI / 180;

// How the globe must stand for the place at (lat, lon) to be before an eye `down` degrees above the horizon: lean, the pole from upright (0..90 to
// the right of who looks, more: its south pole up), and spin, about the poles. A place to the north is brought as near the middle as it goes, and one to
// the south no nearer than `slack` degrees below it: its names would stand on end. (least: it leans a little always, as a globe does)
export function pose(lat, lon, down = 38, least = 20, slack = 30) {
  const top = Math.asin(Math.cos(least * D) * Math.sin(down * D)) / D;                                 // (the parallel before the eye, leant least)
  const face = Math.max(-down, Math.min(top, lat + slack + 15 * Math.max(0, Math.min(1, -lat / 35))));
  const lean = Math.max(least, Math.acos(Math.max(-1, Math.min(1, Math.sin(face * D) / Math.sin(down * D)))) / D);
  // the eye's direction in the ball's frame before it is spun: its longitude there is what must be turned to the place's
  const x = -Math.sin(lean * D) * Math.sin(down * D);     // (turned back by the lean, about Z)
  return { lean, spin: lonOf(x, Math.cos(down * D)) - lon };
}
// how it must stand for the place to lie at the point t of it (its frame, radius 1), of two ways the one nearer to how it stands now: a place held
// under a finger and drawn along
export function poseAt(lat, lon, t, now, low = 4, high = 150) {
  const r = Math.hypot(t[0], t[1]), at = Math.atan2(t[0], t[1]) / D, off = Math.acos(Math.max(-1, Math.min(1, Math.sin(lat * D) / Math.max(1e-6, r)))) / D;
  const near = [at + off, at - off].map((l) => ((l + 540) % 360 + 360) % 360 - 180).sort((a, b) => Math.abs(a - now.lean) - Math.abs(b - now.lean))[0];
  const lean = Math.max(low, Math.min(high, near)), c = Math.cos(lean * D), s = Math.sin(lean * D);
  return { lean, spin: lonOf(c * t[0] - s * t[1], t[2]) - lon };
}
// longitude 0 is at +X on the ball, 90 east at -Z
const lonOf = (x, z) => Math.atan2(-z, x) / D;
// the place's point on the ball as it stands, of radius 1
export function pointOf(lat, lon, { lean, spin }) {
  const a = (lon + spin) * D, p = [Math.cos(lat * D) * Math.cos(a), Math.sin(lat * D), -Math.cos(lat * D) * Math.sin(a)], c = Math.cos(lean * D), s = Math.sin(lean * D);
  return [c * p[0] + s * p[1], -s * p[0] + c * p[1], p[2]];
}
// and back: which place lies at a point of it
export function placeAt([x, y, z], { lean, spin }) {
  const c = Math.cos(lean * D), s = Math.sin(lean * D), px = c * x - s * y, py = s * x + c * y, r = Math.hypot(px, py, z);
  return { lat: Math.asin(py / r) / D, lon: ((lonOf(px, z) - spin + 540) % 360 + 360) % 360 - 180 };
}

// kit: furnish.js's { LU, own, toW, piece, contact, shade, redraw, grp }; at: [x, y, z] mm its feet, yaw: which way it looks
export function makeGlobe({ LU, own, toW, piece, contact, redraw, grp }, at, yaw) {
  const middle = [at[0], at[1], at[2] + FOOT * SIZE], M = toW.clone().multiply(new THREE.Matrix4().makeTranslation(...middle)).multiply(new THREE.Matrix4().makeRotationZ(yaw))
    .multiply(new THREE.Matrix4().makeScale(1000 * SIZE, 1000 * SIZE, 1000 * SIZE)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  const back = M.clone().invert(), size = 1000 * SIZE * Math.cbrt(Math.abs(toW.determinant()));
  let ball = null, ring = [], standing = null, now = pose(44, 14), inked = [], wanted = null;
  const _a = new THREE.Matrix4(), _b = new THREE.Matrix4();
  function set(p) {
    now = p;
    if (!ball) return;
    ball.matrix.copy(M).multiply(_a.makeRotationZ(-p.lean * D)).multiply(_b.makeRotationY(p.spin * D)); ball.matrixWorldNeedsUpdate = true;
    for (const o of ring) { o.matrix.copy(M).multiply(_a.makeRotationZ((REST - p.lean) * D)); o.matrixWorldNeedsUpdate = true; }
    for (const o of inked) { o.matrix.copy(ball.matrix); o.matrixWorldNeedsUpdate = true; }
    if (held?.fast && held.k >= 1) { pin.g.matrix.multiplyMatrices(ball.matrix, held.fast); pin.g.matrixWorldNeedsUpdate = true; }
  }
  const stand = () => (standing ||= (async () => {
    const part = (n, o = {}) => { const t = (q) => loadPbrTex(`assets/models/textures/globe_${n}_${q}.jpg`, { repeat: true, onLoad: redraw }); return own(makePbrMat(LU, t('diff'), { armMap: t('arm'), metal: 0, rough: 1, ...o })); };
    // (the order of globe.glb: horizon, foot, legs, meridian, what of brass stands, the shelf under it)
    const wood = part('wood', { tint: [1.3, .78, .47] }), brass = part('brass', { metal: .7, rough: .8, tint: [2.3, 1.75, 1.05] });
    // (the horizon seen from near: the scan's own picture is too coarse for that. Veneered, as they were: eight boards, mitred, the grain along each)
    const board = (q, o) => loadPbrTex(`assets/pbr/walnut_fine/${q}.jpg`, { repeat: true, onLoad: redraw, ...o });
    const got = await piece('globe', middle, yaw, [own(makePbrMat(LU, board('diff'), { norMap: board('nor', { normal: true }), norGL: true, norStr: .5, roughMap: board('rough'), metal: 0, rough: 1, tint: [.68, .54, .46] })), part('foot', { tint: [1.5, .9, .55] }), wood, brass, brass, part('under', { tint: [1.5, .9, .55] })], SIZE);
    ring = [...got.filter((o) => o.name.startsWith('ring')), meridian({ LU, own, redraw })];
    for (const o of ring) if (!o.parent) { o.matrixAutoUpdate = false; grp.add(o); }
    { const o = got.find((q) => q.name === 'stand_table'); if (o) o.geometry = own(veneer(o.geometry)); }
    const skin = loadPbrTex('assets/globe/earth_small.webp', { repeat: true, onLoad: redraw }); skin.anisotropy = 8;
    const round = own(new THREE.SphereGeometry(RADIUS, 96, 64)), uv = round.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));   // (the picture's first row is the north)
    ball = new THREE.Mesh(round, own(makePbrMat(LU, skin, { metal: 0, rough: .34, solid: true, tint: [.86, .76, .6] })));
    ball.name = 'globe'; ball.matrixAutoUpdate = false; ball.renderOrder = -11.8; grp.add(ball);
    const dark = contact(got.filter((o) => /wood/.test(o.name)).map((o) => ({ geo: o.geometry })), .2 , -FOOT / 1000 + .03);
    dark.matrix.copy(toW).multiply(new THREE.Matrix4().makeTranslation(at[0], at[1], at[2] + .8)).multiply(new THREE.Matrix4().makeRotationZ(yaw)); grp.add(dark);
    set(now); if (wanted) mark(...wanted); if (held) stick(held.k);
    grp.updateMatrixWorld(true); redraw();
  })());

  // ---- looked at near: the map's finer picture; and what is written on it in red ink, laid on the varnish as a wash that only darkens
  // (upload: puts a picture on the card, at a moment when nothing moves)
  let fine = null;
  const sharpen = (upload) => (fine ||= (async () => {
    await stand();
    const im = new Image(); im.src = 'assets/globe/earth.webp'; await im.decode();
    const u = ball.material.uniforms.map, was = u.value, t = own(new THREE.Texture(await createImageBitmap(im, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })));
    for (const k of ['flipY', 'colorSpace', 'wrapS', 'wrapT', 'minFilter', 'magFilter', 'generateMipmaps', 'premultiplyAlpha']) t[k] = was[k];
    t.anisotropy = 8; t.needsUpdate = true;
    upload?.(t); u.value = t; redraw();
  })().catch((e) => { fine = null; console.warn('globe', e); }));
  // dots: every place of the book [{ lat, lon, n }]; rings: those of its open page [{ lat, lon }], and the one looked at, last, whose ring goes round
  // as it is drawn: draw(0..1)
  let pen = null;
  function mark(dots, rings) {
    wanted = [dots, rings];
    if (!ball) return;
    pen ||= inkPen({ own });
    for (const o of inked) { o.geometry.dispose(); grp.remove(o); }
    inked = pen.write(dots, rings, RADIUS, 1000 * SIZE);
    for (const o of inked) { o.matrixAutoUpdate = false; grp.add(o); }
    set(now); redraw();
  }
  const draw = (k) => pen?.draw(k);
  // The pin: put in at a place, k 0 (in the hand, past the window's foot) .. 1 (its point in the ball); in, it goes round with it
  let pin = null, held = null;                             // (held: { lat, lon, k, fast: how it stood to the ball when it was put in })
  const E = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, Math.cos(38 * D), -Math.sin(38 * D)), new THREE.Vector3(0, Math.sin(38 * D), Math.cos(38 * D))], facing = new THREE.Matrix4().makeBasis(...E);
  const _m = new THREE.Matrix4(), _w = new THREE.Vector3(), MM = 1 / (1000 * SIZE);
  function flag(place) {
    if (!pin) { pin = makePin({ LU, own }); grp.add(pin.g); }
    held = null; pin.g.visible = !!place;
    if (!place) return;
    const n = new THREE.Vector3(...pointOf(place.lat, place.lon, place.pose || now));
    pin.name(place.name, new THREE.Vector3(n.dot(E[0]), n.dot(E[1]), n.dot(E[2])));
    held = { lat: place.lat, lon: place.lon, k: 0, fast: null };
  }
  function stick(k) {
    if (!held) return;
    if (!ball) { held.k = k; return; }
    if (k < 1 && held.k >= 1) held.from = pin.g.matrix.clone();   // (drawn out from where it has gone round to)
    held.k = k;
    const spot = new THREE.Vector3(...pointOf(held.lat, held.lon, now)).multiplyScalar(RADIUS);
    if (k >= 1 && !held.fast) held.fast = _m.copy(ball.matrix).invert().multiply(new THREE.Matrix4().copy(M).multiply(_a.makeTranslation(spot.x, spot.y, spot.z)).multiply(facing).multiply(_b.makeScale(MM, MM, MM))).clone();
    if (k >= 1) pin.g.matrix.multiplyMatrices(ball.matrix, held.fast);
    else {
      // (first off along its own way in, then down to the reader's hand)
      const out = 1 - k, off = Math.min(1, out / .35), e = out * out * (3 - 2 * out);
      _w.copy(E[2]).multiplyScalar(.045 * off).addScaledVector(E[1], .02 * off - .33 * e).addScaledVector(E[0], .16 * e).addScaledVector(E[2], .16 * e);
      const base = held.from ? held.from.clone() : new THREE.Matrix4().copy(M).multiply(_a.makeTranslation(spot.x, spot.y, spot.z)).multiply(facing).multiply(_b.makeScale(MM, MM, MM));
      _w.applyMatrix4(_m.copy(M).setPosition(0, 0, 0)); pin.g.matrix.copy(_m.makeTranslation(_w.x, _w.y, _w.z).multiply(base));
    }
    pin.shade(Math.max(0, 1 - (1 - k) * 8)); pin.g.visible = k > 0; pin.g.matrixWorldNeedsUpdate = true; redraw();
  }

  // how far off a sight meets it, or Infinity
  const _r = new THREE.Ray(), _s = new THREE.Sphere(new THREE.Vector3(), RADIUS), _x = new THREE.Box3(new THREE.Vector3(-.225, -.262, -.225), new THREE.Vector3(.225, .01, .225)), _p = new THREE.Vector3();
  function hit(ray) {
    if (!ball) return Infinity;
    _r.copy(ray).applyMatrix4(back); _r.direction.normalize();
    let best = Infinity;
    for (const q of [_r.intersectSphere(_s, _p)?.distanceTo(_r.origin), _r.intersectBox(_x, _p)?.distanceTo(_r.origin)]) if (q !== undefined) best = Math.min(best, q);
    return best * size;
  }
  // the point of the ball (its frame, radius 1) a sight line meets, or, past its edge, comes nearest to
  function touch(ray) {
    _r.copy(ray).applyMatrix4(back); _r.direction.normalize();
    const on = _r.intersectSphere(_s, _p); if (!on) _r.closestPointToPoint(_s.center, _p);
    const l = _p.length() || 1;
    return { t: [_p.x / l, _p.y / l, _p.z / l], on: !!on };
  }
  // the eye d mm off its middle, `down` degrees above the horizon; and a point of the ball (radius 1), in the world
  const eye = (d, down) => new THREE.Vector3(0, Math.sin(down * D) * d, Math.cos(down * D) * d).divideScalar(1000 * SIZE).applyMatrix4(M);
  const inWorld = (t) => new THREE.Vector3(...t).multiplyScalar(RADIUS).applyMatrix4(M);
  return { stand, set, hit, touch, eye, inWorld, sharpen, mark, draw, flag, stick, middle, yaw, round: RADIUS * 1000 * SIZE, pose: () => now };
}

// the octagon's picture laid along its eight sides, round its edges too
function veneer(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone(), P = g.attributes.position, N = g.attributes.normal, uv = new Float32Array(P.count * 2), EIGHTH = Math.PI / 4, SPAN = .3;
  for (let i = 0; i < P.count; i += 3) {
    let x = 0, z = 0; for (let k = 0; k < 3; k++) { x += P.getX(i + k); z += P.getZ(i + k); }
    const side = Math.round(Math.atan2(z, x) / EIGHTH), a = side * EIGHTH, c = Math.cos(a), s = Math.sin(a), flat = Math.abs(N.getY(i) + N.getY(i + 1) + N.getY(i + 2)) > 1.5;
    for (let k = i; k < i + 3; k++) { const along = -s * P.getX(k) + c * P.getZ(k), out = c * P.getX(k) + s * P.getZ(k); uv[2 * k] = (along + side * .37) / SPAN; uv[2 * k + 1] = (flat ? out : P.getY(k) + .2) / SPAN + side * .29; }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}

// ---------------------------------------------------------------- the meridian
// A ring of brass, square of section, its edges just broken; both faces divided to the degree and numbered from the line to the poles, cut in and
// blacked. In the stand's frame, the pole where the scan's pointer is; what it is made of is the brass of a photograph (pbr/old_brass)
function meridian({ LU, own, redraw }) {
  const R0 = .1535, R1 = .1655, T = .0026, B = .0005, N = 180, W = 4096, H = 160, BAND = 104, PX = W / (Math.PI * (R0 + R1) / 2 * 1000);   // (m; px, px to the mm)
  const canvas = () => { const c = Object.assign(document.createElement('canvas'), { width: W, height: H }); return [c, c.getContext('2d')]; };
  const [c, x] = canvas(), [cr, xr] = canvas(), tex = (cv) => { const t = own(new THREE.CanvasTexture(cv)); t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  const map = tex(c), rough = tex(cr);
  // (u 0..1: from the north pole round to the south; v: from the outer edge to the inner)
  const cut = (g, ink, wide) => {
    g.strokeStyle = g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 32px Baskerville, Georgia, serif';
    for (const [y, w] of [[BAND - 8, 1.6], [BAND - 24, 1.6], [BAND - 40, 1.6], [9, 2.4]]) { g.lineWidth = w * wide; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    for (let d = 0; d <= 180; d++) {
      const at = d / 180 * W, n = Math.abs(90 - d), five = d % 5 === 0, ten = d % 10 === 0;
      g.lineWidth = (ten ? 2.4 : 1.7) * wide; g.beginPath(); g.moveTo(at, BAND - 8); g.lineTo(at, BAND - (ten ? 48 : five ? 40 : 24)); g.stroke();
      // (every other degree filled, as such scales are)
      if (d % 2 && d < 180) g.fillRect(at, BAND - 16, W / 180, 8);
      if (ten && d % 180) g.fillText(String(n), at, BAND - 66);
    }
  };
  const lay = async (name, g) => { const im = new Image(); im.src = `assets/pbr/old_brass/${name}.jpg`; await im.decode(); for (let i = 0; i < W; i += 1024) { g.save(); if (i / 1024 % 2) { g.translate(2 * i + 1024, 0); g.scale(-1, 1); } g.drawImage(im, 0, i / 1024 * 170, 1024, H, i, 0, 1024, H); g.restore(); } };
  x.fillStyle = '#8a6a3c'; x.fillRect(0, 0, W, H); xr.fillStyle = '#777'; xr.fillRect(0, 0, W, H);
  (async () => {
    await Promise.all([lay('diff', x), lay('rough', xr)]);
    x.filter = 'blur(2.5px)'; x.globalAlpha = .4; cut(x, '#2a1a0a', 2.2); x.filter = 'none'; x.globalAlpha = .9; cut(x, '#171009', 1); x.globalAlpha = 1; cut(xr, '#b0b0b0', 1);
    map.needsUpdate = rough.needsUpdate = true; redraw();
  })().catch((e) => console.warn('meridian', e));
  // the section, once round: [r, z, nr, nz, v]
  const edge = (BAND + 28) / H, vOut = 2 / H, vIn = (BAND - 2) / H, S = [
    [R0 + B, T, 0, 1, vIn], [R1 - B, T, 0, 1, vOut], [R1 - B, T, .7, .7, edge], [R1, T - B, .7, .7, edge + .02], [R1, T - B, 1, 0, edge + .02], [R1, B - T, 1, 0, edge + .15], [R1, B - T, .7, -.7, edge], [R1 - B, -T, .7, -.7, edge + .02],
    [R1 - B, -T, 0, -1, vOut], [R0 + B, -T, 0, -1, vIn], [R0 + B, -T, -.7, -.7, edge], [R0, B - T, -.7, -.7, edge + .02], [R0, B - T, -1, 0, edge], [R0, T - B, -1, 0, edge + .15], [R0, T - B, -.7, .7, edge], [R0 + B, T, -.7, .7, edge + .02]];
  const pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= N * 2; i++) {
    const a = (90 - REST - i / N * 180) * D, ca = Math.cos(a), sa = Math.sin(a);                        // (from the pole, by the right of who looks)
    for (const [r, z, nr, nz, v] of S) { pos.push(ca * r, sa * r, z); nor.push(ca * nr, sa * nr, nz); uv.push(nz < -.9 ? -i / N : i / N, v); }
  }
  for (let i = 0; i < N * 2; i++) for (let q = 0; q < S.length; q += 2) { const b = i * S.length + q, d = b + S.length; idx.push(b, d, b + 1, b + 1, d, d + 1); }
  const g = own(new THREE.BufferGeometry()); for (const [n, v, k] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2]]) g.setAttribute(n, new THREE.Float32BufferAttribute(v, k)); g.setIndex(idx);
  const m = new THREE.Mesh(g, own(makePbrMat(LU, map, { roughMap: rough, metal: .62, rough: 1.7, solid: true, tint: [1.2, 1.1, .92] }))); m.name = 'ring_meridian'; m.renderOrder = -11.8; return m;
}

// ---------------------------------------------------------------- a pin with a paper flag, as set in campaign maps
// kit: { LU, own }. In mm, its point at 0: x the reader's right, y up the window, z toward the eye
function makePin({ LU, own }) {
  const g = new THREE.Group(), H = 9.4, c = document.createElement('canvas'), x = c.getContext('2d'); g.visible = false; g.matrixAutoUpdate = false;
  const paper = new Image(); paper.src = 'img/paper.svg';
  const plain = (rgb) => { const q = document.createElement('canvas'); q.width = q.height = 4; const y = q.getContext('2d'); y.fillStyle = rgb; y.fillRect(0, 0, 4, 4); const t = own(new THREE.CanvasTexture(q)); t.colorSpace = THREE.NoColorSpace; return t; };
  const steel = own(makePbrMat(LU, plain('rgb(150,150,152)'), { metal: 1, rough: .35, solid: true })), bead = own(makePbrMat(LU, plain('rgb(120,22,18)'), { metal: 0, rough: .18, solid: true }));
  let sheet = null, made = [];
  // up: which way the ball's face looks here (reader's frame, unit); the flag flies away from the ball's shoulder
  function name(text, up) {
    for (const m of made) { m.geometry.dispose(); g.remove(m); }
    const px = 14, font = '600 86px Baskerville, "Songti SC", Georgia, serif';
    x.font = font; const w = Math.min(64, x.measureText(text).width / px + 5.4);
    c.width = Math.ceil(w * px); c.height = Math.ceil(H * px);
    x.fillStyle = '#e9dcbd'; x.fillRect(0, 0, c.width, c.height);
    if (paper.complete && paper.naturalWidth) { x.globalCompositeOperation = 'multiply'; x.drawImage(paper, 0, 0, c.width, c.width); x.globalCompositeOperation = 'source-over'; }
    const e = x.createLinearGradient(0, 0, 0, c.height); e.addColorStop(0, 'rgba(120,84,40,.22)'); e.addColorStop(.16, 'rgba(120,84,40,0)'); e.addColorStop(.86, 'rgba(120,84,40,0)'); e.addColorStop(1, 'rgba(120,84,40,.26)'); x.fillStyle = e; x.fillRect(0, 0, c.width, c.height);
    x.strokeStyle = 'rgba(150,40,28,.75)'; x.lineWidth = 3; x.strokeRect(9, 9, c.width - 18, c.height - 18);
    x.fillStyle = '#241a10'; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, c.width / 2, c.height * .53, c.width - 5 * px * .7);
    sheet?.dispose(); sheet = new THREE.CanvasTexture(c); sheet.colorSpace = THREE.NoColorSpace; sheet.flipY = false; sheet.anisotropy = 8;
    const stem = up.clone().add(new THREE.Vector3(0, .62, .12)).normalize(), LONG = 21, top = stem.clone().multiplyScalar(LONG), left = up.x < -.12 ? -1 : 1;
    const needle = new THREE.CylinderGeometry(.34, .2, LONG, 10).translate(0, LONG / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), stem));
    const head = new THREE.SphereGeometry(1.35, 18, 12).translate(...top.toArray());
    // (the paper wrapped about the needle at one edge, bent a little by its own spring)
    const n = 14, pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) for (const j of [0, 1]) {
      const a = i / n, d = 1 - .13 - j * H / LONG, z = .5 + 1.5 * Math.sin(a * 2.6) + (left > 0 ? .9 : .4) * a, p = stem.clone().multiplyScalar(LONG * d);
      pos.push(p.x + left * a * w, p.y, p.z + z); uv.push(left > 0 ? a : 1 - a, j);
    }
    for (let i = 0; i < n; i++) { const b = 2 * i; idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
    const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); f.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); f.setIndex(idx); f.computeVertexNormals();
    if (left < 0) { const q = f.attributes.normal; for (let i = 0; i < q.count; i++) q.setXYZ(i, -q.getX(i), -q.getY(i), -q.getZ(i)); }
    flag.uniforms.map.value = sheet;
    made = [[shadeOf(up, stem.clone().multiplyScalar(LONG), left, w), dark, -11.65], [needle, steel, -11.6], [head, bead, -11.59], [f, flag, -11.58]].map(([geo, m, r]) => { const o = new THREE.Mesh(geo, m); o.renderOrder = r; o.frustumCulled = false; g.add(o); return o; });
  }
  const flag = own(makePbrMat(LU, plain('rgb(233,220,189)'), { metal: 0, rough: .85, solid: true })); flag.side = THREE.DoubleSide;
  for (const m of [steel, bead, flag]) m.depthWrite = false;      // (drawn from the back to the front; the room's occlusion, reckoned for things of the size of books, would lay a cloud about it)
  // The shadow of it on the ball, the light from the window's side and above: the paper's outline carried down along the light, softer the farther off
  const S = [128, 64], soft = document.createElement('canvas'); [soft.width, soft.height] = S;
  { const y = soft.getContext('2d'); y.fillStyle = '#000'; y.fillRect(0, 0, ...S); y.filter = 'blur(5px)'; y.fillStyle = '#fff'; y.fillRect(16, 14, S[0] - 32, S[1] - 28); }
  const cloud = own(new THREE.CanvasTexture(soft)); cloud.colorSpace = THREE.NoColorSpace;
  const dark = own(new THREE.ShaderMaterial({ uniforms: { map: { value: cloud }, k: { value: 1 } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D map; uniform float k; varying vec2 u; void main() { gl_FragColor = vec4(vec3(1.0) - vec3(0.42, 0.46, 0.5) * texture2D(map, u).r * k, 1.0); }',
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
  const RAD = RADIUS * 1000 * SIZE, L = new THREE.Vector3(-.36, -.46, -.81).normalize();
  function shadeOf(up, top, left, w) {
    const pos = [], uv = [], idx = [], mid = up.clone().multiplyScalar(-RAD), o = new THREE.Vector3(), ray = new THREE.Ray(), ball = new THREE.Sphere(mid, RAD + .12), hit = new THREE.Vector3();
    const down = (p) => { ray.origin.copy(p).addScaledVector(L, -40); ray.direction.copy(L); if (!ray.intersectSphere(ball, hit)) { ray.closestPointToPoint(mid, hit); hit.sub(mid).setLength(RAD + .12).add(mid); } pos.push(hit.x, hit.y, hit.z); };
    const sheetOf = (nx, ny, at) => { const b = pos.length / 3; for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const [u, v] = [i / nx, j / ny]; at(u, v); down(o); uv.push(u, v); } for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const q = b + i * (ny + 1) + j; idx.push(q, q + 1, q + ny + 1, q + ny + 1, q + 1, q + ny + 2); } };
    const M_ = 2.2;                                         // (mm: how far the blur runs over the paper's edge)
    sheetOf(12, 4, (u, v) => { o.copy(top).multiplyScalar(.87 - (v * (H + 2 * M_) - M_) / top.length()); o.x += left * (u * (w + 2 * M_) - M_); });
    // (and the needle's: a line, thin at the point)
    sheetOf(1, 6, (u, v) => { o.copy(top).multiplyScalar(v * .98); o.x += (u - .5) * (1.1 + v * 2.2); });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); return geo;
  }
  // (k: how near it is to where it goes in: in the hand it throws none here)
  return { g, name, shade: (k) => { dark.uniforms.k.value = k; if (made[0]) made[0].visible = k > .02; } };
}

// ---------------------------------------------------------------- the red ink
// Dots and rings as small patches bent to the ball, their shapes on one sheet: drawn with a steel pen, no two rings alike.
const INK = 'vec3(0.50, 0.055, 0.045)';
export function inkPen({ own }) {
  const CELL = 128, W = CELL * 8, c = Object.assign(document.createElement('canvas'), { width: W, height: CELL }), x = c.getContext('2d');
  const tex = own(new THREE.CanvasTexture(c)); tex.colorSpace = THREE.NoColorSpace; tex.flipY = false; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const make = (drawn) => own(new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, k: { value: drawn ? 0 : 3 } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    vertexShader: 'attribute vec3 turn; varying vec2 u; varying vec3 a; void main() { u = uv; a = turn; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform float k; varying vec2 u; varying vec3 a;
      void main() { float at = a.z < 0.5 ? 0.0 : mod(atan(a.y, a.x) + 1.65, 6.2832) / 6.2832, i = texture2D(map, u).r * smoothstep(at, at + 0.04, k); if (i < 0.004) discard; gl_FragColor = vec4(mix(vec3(1.0), ${INK}, i * 0.92), 1.0); }`,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
  const still = make(false), going = make(true);
  // (a ring as a hand draws it: begun a little outside, not quite round, its end past its beginning)
  function ringAt(px, py) {
    const m = CELL / 2, r0 = m * .74, e = .04 + rnd() * .05, tilt = rnd() * 3, from = -1.9 + rnd() * .5;
    x.strokeStyle = '#fff'; x.lineCap = 'round';
    for (let i = 0; i < 84; i++) {
      const at = (k) => { const a = from + k / 84 * 6.75, r = r0 * (1 + e * Math.cos(2 * (a - tilt)) + .05 * (k / 84 - .5)); return [px + m + Math.cos(a) * r, py + m + Math.sin(a) * r * .95]; };
      x.lineWidth = 5.4 + 3 * Math.sin(i / 84 * Math.PI) + rnd() * .8; x.beginPath(); x.moveTo(...at(i)); x.lineTo(...at(i + 1.2)); x.stroke();
    }
  }
  x.fillStyle = '#000'; x.fillRect(0, 0, W, CELL);
  for (let i = 0; i < 4; i++) {                            // (dots, each a touch of the pen)
    x.fillStyle = '#fff'; x.beginPath();
    for (let a = 0; a <= 20; a++) { const r = CELL * .3 * (.9 + rnd() * .16); x.lineTo(i * CELL + CELL / 2 + Math.cos(a / 20 * 6.283) * r, CELL / 2 + Math.sin(a / 20 * 6.283) * r); }
    x.fill(); ringAt((4 + i) * CELL, 0);
  }
  tex.needsUpdate = true;
  // -> meshes in the ball's own frame. R: its radius (m), mm: how many mm of the room a metre of it is
  function write(dots, rings, R, mm) {
    const k = 1 / mm / R;                                  // (k: from mm on the ball to its radius)
    // (a square of side 2 r mm about the place, cell i of the sheet; round: drawn round as k goes)
    const patch = (to, p, r, i_, across = 1, round = false) => {
      const a = p.lon * D, f = p.lat * D, C = [Math.cos(f) * Math.cos(a), Math.sin(f), -Math.cos(f) * Math.sin(a)], E = [-Math.sin(a), 0, -Math.cos(a)], N = [-Math.sin(f) * Math.cos(a), Math.cos(f), Math.sin(f) * Math.sin(a)];
      const base = to.pos.length / 3;
      for (let j = 0; j <= across; j++) for (let i = 0; i <= across; i++) {
        const s = i / across, t = j / across, ex = (2 * s - 1) * r * k, ny = (1 - 2 * t) * r * k, q = [0, 1, 2].map((m) => C[m] + E[m] * ex + N[m] * ny), l = Math.hypot(...q) / (R * 1.0007);
        to.pos.push(...q.map((g) => g / l)); to.uv.push((i_ + s) / 8, t); to.turn.push(s - .5, t - .5, round ? 1 : 0);
      }
      for (let j = 0; j < across; j++) for (let i = 0; i < across; i++) { const b = base + j * (across + 1) + i, d = b + across + 1; to.idx.push(b, d, b + 1, b + 1, d, d + 1); }
    };
    const lay = (to, mat) => {
      if (!to.idx.length) return [];
      const g = new THREE.BufferGeometry(); for (const [a, v, s] of [['position', to.pos, 3], ['uv', to.uv, 2], ['turn', to.turn, 3]]) g.setAttribute(a, new THREE.Float32BufferAttribute(v, s)); g.setIndex(to.idx);
      const m = new THREE.Mesh(g, mat); m.renderOrder = -11.7; return [m];
    };
    const some = { pos: [], uv: [], turn: [], idx: [] }, last = { pos: [], uv: [], turn: [], idx: [] };
    dots.forEach((p, i) => { const r = Math.min(1.7, .8 + .24 * Math.log(p.n || 1)) / .6; patch(some, p, r, i % 4); });
    rings.forEach((p, i) => { const now = i === rings.length - 1; patch(now ? last : some, p, now ? 4.6 : 3.4, 4 + i % 4, 2, now); });
    return [...lay(some, still), ...lay(last, going)];
  }
  return { write, draw: (k) => { going.uniforms.k.value = k * 1.1; } };
}
