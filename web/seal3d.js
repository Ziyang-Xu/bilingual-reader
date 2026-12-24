// The wax seal coming to a page and going from it, in the book's scene (seal.js: when, where, and what stays on the page).
//
// A stick of sealing wax is brought from the desk's edge over the place, the wax drops and spreads, the stick goes back; the brass seal comes,
// is pressed straight down, held, and lifted (the wax clinging a moment), and goes. The wax is a small mesh that takes its shape from 24
// pictures of its heights (assets/seal/, tools/study_assets/build_seal.py) and is lit exactly as the page it lies on: its picture is the page's
// own with the wax multiplied into it, as the page's layer of marks has it afterwards, so that nothing changes when the one takes over from
// the other. The seal and the stick are lit as anything on the desk is. Also here: the seal and the stick as they stand on the writing table.
//
// Lengths: a group of its own on the page, its origin the middle of the impression, x right, y up the page, z toward the eye, in mm (scaled to
// the page's px); on the desk the thing's own mm.
import * as THREE from './vendor/three.module.js';
import { parseGLB } from './glb.js?v=1798115315';
import { makePbrMat, loadPbrTex } from './pbr_mat.js?v=1798115315';
import { makeSolidShadow } from './solidshadow.js?v=1798115315';
import { smooth, part, clamp01 } from './openbook.js?v=1798115315';

const DIR = 'assets/seal/';
const GRID = 120;                                     // (the wax mesh's squares a side)
const STICK = { w: 9, l: 80, tip: 24, way: new THREE.Vector3(.5, -.62, .6).normalize() };   // (mm; its tip over the page as it drips; from the tip to the hand)
// when, ms: the stick comes, drips, goes; the seal comes, is pressed, held, lifted, goes; the words are written
export const AT = { come: [0, 800], drip: [800, 2350], go: [2350, 3000], near: [2250, 3050], press: [3050, 3500], hold: [3500, 4000], lift: [4000, 4350], away: [4350, 5100], write: [4700, 5700] };
export const LONG = AT.write[1];
// the drops: when each lands (a part of the dripping) and where (mm from the middle)
const DROPS = [[.02, -.5, .4], [.14, .8, -.3], [.27, -.2, -.85], [.4, .45, .75], [.53, -.75, -.1], [.66, .15, .05]];

// on the writing table: where the seal stands and where the stick lies by it, its tip toward the reader (mm from the set's middle)
const SEAL = new THREE.Vector3(-13, 4, .4), STICKAT = new THREE.Vector3(16, -30, 5.2), LIE = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(.2, .98, 0).normalize());
let assets = null;
// the pictures, the heights and the seal's mesh, once for the page's life
export function loadSeal() {
  assets ||= (async () => {
    const get = async (f) => { const r = await fetch(DIR + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
    const bmp = async (f, o) => createImageBitmap(await (await get(f)).blob(), o);
    const [meta, glb, atlas, hs, rest] = await Promise.all([get('wax.json').then((r) => r.json()), get('seal.glb').then((r) => r.arrayBuffer()).then(parseGLB),
      bmp('wax_atlas.webp'), bmp('wax_h.png', { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), bmp('wax.webp')]);
    const c = Object.assign(document.createElement('canvas'), { width: hs.width, height: hs.height }), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(hs, 0, 0);
    // (each frame's heights at the mesh's own corners, mm)
    const heights = [], n = meta.n;
    for (let f = 0; f < meta.frames; f++) {
      const d = x.getImageData((f % meta.cols) * n, Math.floor(f / meta.cols) * n, n, n).data, h = new Float32Array((GRID + 1) ** 2);
      for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) {
        const k = (Math.min(n - 1, Math.round(j / GRID * n)) * n + Math.min(n - 1, Math.round(i / GRID * n))) * 4;
        h[j * (GRID + 1) + i] = (d[k] * 256 + d[k + 1]) / 65535 * meta.hmax;
      }
      heights.push(h);
    }
    c.width = 0; hs.close();
    const geo = glb.parts[0].geo;
    return { meta, geo, atlas, heights, rest };
  })().catch((e) => { assets = null; throw e; });
  return assets;
}
const brass = (LU, redraw) => makePbrMat(LU, loadPbrTex(`${DIR}seal_diff.jpg`, { repeat: true, onLoad: redraw }), { armMap: loadPbrTex(`${DIR}seal_arm.jpg`, { repeat: true, onLoad: redraw }), metal: 1, rough: .72, tint: [2.1, 1.75, 1.18], solid: true });

// sealing wax in the stick: its own dull red, mottled, a little darker at the melted end
function stickTex(canvas, texOf) {
  const [c, x] = canvas(64, 256, 1);
  x.fillStyle = '#431310'; x.fillRect(0, 0, 64, 256);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) { const v = rnd(); x.fillStyle = v < .5 ? `rgba(40,6,4,${.08 + rnd() * .12})` : `rgba(126,44,32,${.06 + rnd() * .1})`; x.beginPath(); x.ellipse(rnd() * 64, rnd() * 256, 1 + rnd() * 4, 1 + rnd() * 7, 0, 0, 7); x.fill(); }
  const g = x.createLinearGradient(0, 0, 0, 40); g.addColorStop(0, 'rgba(25,4,2,.7)'); g.addColorStop(1, 'rgba(25,4,2,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 40);
  return texOf(c);
}
// the stick along +z from its melted tip: a square stick with round edges, its end run and blunt
function stickMesh(mat) {
  const { w, l } = STICK, r = 1.6, s = new THREE.Shape(), a = w / 2;
  s.moveTo(-a + r, -a); s.lineTo(a - r, -a); s.quadraticCurveTo(a, -a, a, -a + r); s.lineTo(a, a - r); s.quadraticCurveTo(a, a, a - r, a);
  s.lineTo(-a + r, a); s.quadraticCurveTo(-a, a, -a, a - r); s.lineTo(-a, -a + r); s.quadraticCurveTo(-a, -a, -a + r, -a);
  const body = new THREE.ExtrudeGeometry(s, { depth: l - 6, bevelEnabled: true, bevelSize: .8, bevelThickness: 1, bevelOffset: -.8, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, 5);
  const end = new THREE.SphereGeometry(w * .5, 20, 14).scale(1, .94, 1.25).translate(0, 0, 5.2);
  for (const g of [body, end]) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getY(i)) / 24 + .5, p.getZ(i) / l); }
  const o = new THREE.Group();
  for (const g of [body, end]) { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 61; o.add(m); }
  return o;
}
const box = (x0, x1, y0, y1, z0, z1) => [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => new THREE.Vector3(x, y, z))));
// the corners of what throws the shadows: the seal's face and its handle, the stick
const disc = (r, z, n = 16) => Array.from({ length: n }, (_, i) => new THREE.Vector3(Math.cos(i / n * 2 * Math.PI) * r, Math.sin(i / n * 2 * Math.PI) * r, z));
// (as the scan is turned: the face, the neck, the knob at its end)
const SEAL_SOLIDS = [[...disc(18.5, 0), ...disc(17.5, 8)], [...disc(7.7, 6), ...disc(8.4, 58)], [...disc(9, 55), ...disc(17.6, 78), ...disc(17.6, 88), ...disc(12.6, 102)]];
const STICK_SOLID = box(-4.5, 4.5, -4.5, 4.5, 2, STICK.l);
const NOWHERE = [];                                   // (nothing stands on the page)

// deps: { THREE, litMat, texOf, canvas, LU, draw(), page(side) -> { grp, top, W, H, X (the page's left edge in its group), pic (its picture) } or null,
//   light() -> { room, lamp } in the world, eye() -> the eye in the world, window(v) -> [x, y] of a world point, mm(X, Y, Z) the desk, set() the desk's own or null, compile(obj) }
export function makeSeal3d({ litMat, texOf, canvas, LU, draw, page, light, eye, window_, desk, compile }) {
  const own = (m) => m;
  let kit = null;                                      // (what is kept between one seal and the next: the meshes of the seal and the stick)
  function things(a) {
    if (kit) return kit;
    const seal = new THREE.Mesh(a.geo, brass(LU, draw)); seal.frustumCulled = false; seal.renderOrder = 61;
    const red = makePbrMat(LU, stickTex(canvas, texOf), { rough: .34, metal: 0, solid: true });
    const stick = stickMesh(red), drop = new THREE.Mesh(new THREE.SphereGeometry(2.4, 14, 10), red);
    drop.frustumCulled = false; drop.renderOrder = 61;
    const shade = makeSolidShadow({ LU, own }, 4, 16);
    shade.mesh.renderOrder = 57;
    return (kit = { seal, stick, drop, shade });
  }
  // the wax on the page: its mesh, and the picture on it made of the page's own with the wax multiplied in
  function wax(a, pg, q) {
    const kx = pg.W / q.W, ky = pg.H / q.H, size = q.size * kx, dpr = devicePixelRatio || 1;
    const side = Math.max(16, Math.round(q.size * dpr)), [cv, cx] = canvas(side, side, 1), [mix, mx] = canvas(a.meta.n, a.meta.n, 1);
    const tex = texOf(cv, { mip: false });
    const geo = new THREE.BufferGeometry(), nv = (GRID + 1) ** 2, pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), rest = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), I = [];
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) { const k = j * (GRID + 1) + i; uv[2 * k] = i / GRID; uv[2 * k + 1] = j / GRID; nor[3 * k + 2] = rest[3 * k + 2] = 1; }
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const k = j * (GRID + 1) + i, b = k + GRID + 1; I.push(k, b, k + 1, k + 1, b, b + 1); }
    geo.setIndex(I);
    for (const [n, v, s] of [['position', pos, 3], ['normal', nor, 3], ['rest', rest, 3], ['uv', uv, 2]]) geo.setAttribute(n, new THREE.BufferAttribute(v, s));
    const like = pg.top.material, defines = { ...like.defines }; delete defines.INK; delete defines.TISSUE; delete defines.RELIEF;
    const mat = new THREE.ShaderMaterial({ uniforms: { ...like.uniforms, map: { value: tex }, opacity: { value: 1 } }, defines, vertexShader: like.vertexShader, fragmentShader: like.fragmentShader,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,   // (no depth written: post.js would lay its shade of narrow places about it, which the page's own seal has not)
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 55;
    // (the page's picture behind the square, in the picture's own px)
    const pic = pg.pic, pk = pic ? pic.width / q.W : 1;
    let made = '';
    const paint = (fa, fb, t) => {
      const key = `${fa}|${fb}|${Math.round(t * 6)}`;
      if (key === made) return; made = key;
      const n = a.meta.n, at = (f) => [(f % a.meta.cols) * n, Math.floor(f / a.meta.cols) * n, n, n, 0, 0, n, n];
      let src = a.rest;
      if (fa >= 0) {
        mx.globalCompositeOperation = 'copy'; mx.globalAlpha = 1; mx.drawImage(a.atlas, ...at(fa));
        if (fb !== fa && t > 0) { mx.globalCompositeOperation = 'source-atop'; mx.globalAlpha = t; mx.drawImage(a.atlas, ...at(fb)); mx.globalCompositeOperation = 'destination-over'; mx.globalAlpha = t; mx.drawImage(a.atlas, ...at(fb)); }
        mx.globalAlpha = 1; mx.globalCompositeOperation = 'source-over';
        src = mix;
      }
      cx.globalCompositeOperation = 'copy'; cx.fillStyle = '#f2e8d2';
      if (pic && pic.width) cx.drawImage(pic, (q.x - q.size / 2) * pk, (q.y - q.size / 2) * pk, q.size * pk, q.size * pk, 0, 0, side, side); else cx.fillRect(0, 0, side, side);
      cx.globalCompositeOperation = 'multiply'; cx.drawImage(src, 0, 0, side, side);
      cx.globalCompositeOperation = 'destination-in'; cx.drawImage(src, 0, 0, side, side);
      cx.globalCompositeOperation = 'source-over';
      tex.needsUpdate = true;
    };
    // h: the heights (mm), a function of the corner; e: the eye in the group's mm (what stands above the page seen where it lies)
    const shape = (h, e, moved = null) => {
      const span = a.meta.span;
      for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) {
        const k = j * (GRID + 1) + i, X = (i / GRID - .5) * span, Y = (.5 - j / GRID) * span, z = h(k) + .12, f = z / Math.max(50, e.z);
        let p = [X - (X - e.x) * f, Y - (Y - e.y) * f, z];
        if (moved) p = moved(p, X, Y);
        pos[3 * k] = p[0]; pos[3 * k + 1] = p[1]; pos[3 * k + 2] = p[2];
      }
      geo.attributes.position.needsUpdate = true;
    };
    return { mesh, paint, shape, size, ky, dispose: () => { geo.dispose(); mat.dispose(); tex.dispose(); cv.width = 0; mix.width = 0; } };
  }
  // the group on the page where the seal goes; null where there is no page of the scene
  function ground(a, q) {
    const pg = page(q.side);
    if (!pg) return null;
    const grp = new THREE.Group(), w = wax(a, pg, q), k = w.size / a.meta.span;
    grp.position.set(pg.X + q.x * pg.W / q.W, -q.y * pg.H / q.H, 0); grp.scale.setScalar(k);
    grp.add(w.mesh);
    pg.grp.add(grp); grp.updateMatrixWorld(true);
    const back = grp.matrixWorld.clone().invert(), e = eye().applyMatrix4(back), L = light();
    const room = L.room.clone().transformDirection(back), lamp = L.lamp ? L.lamp.clone().applyMatrix4(back) : null;
    // (a point of the window's px, mm below the group's middle that stands for "out of the window at its foot")
    const here = window_(grp.localToWorld(new THREE.Vector3(0, 0, 0))), px = window_(grp.localToWorld(new THREE.Vector3(0, -100, 0)))[1] - here[1];
    const below = (innerHeight - here[1]) / Math.max(.2, px / 100);
    return { pg, grp, w, e, room, lamp, below, here };
  }
  // where what comes to the page comes from: the thing on the desk if it is in sight, else out past the window's foot, to the reader's right
  function home(G, standing) {
    const at = standing && desk()?.where();
    if (at) {
      const [x, y] = window_(at);
      if (x > 0 && x < innerWidth && y > 0 && y < innerHeight) return { p: at.clone().applyMatrix4(G.grp.matrixWorld.clone().invert()), desk: true };
    }
    return { p: new THREE.Vector3(70, -(G.below + 130), 25), desk: false };
  }
  // the smooth way from a to b, a little up over it
  const way = (a, b, t, arch = 0) => a.clone().lerp(b, smooth(clamp01(t))).add(new THREE.Vector3(0, 0, Math.sin(Math.PI * smooth(clamp01(t))) * arch));
  const Z = new THREE.Vector3(0, 0, 1);

  function shadows(G, seal, stick) {
    const list = [], put = (o, pts) => { o.updateMatrix(); list.push({ pts: pts.map((p) => p.clone().applyMatrix4(o.matrix)) }); };
    const none = () => list.push(null);
    for (const pts of SEAL_SOLIDS) if (seal) put(seal, pts); else none();
    if (stick) put(stick, STICK_SOLID); else none();
    const down = seal && seal.position.z < 7;
    kit.shade.mesh.visible = !!(seal || stick);
    if (kit.shade.mesh.visible) kit.shade.set(list, down ? list[0].pts.slice(0, 16).map((p) => [p.x, p.y]) : NOWHERE, G.room, G.lamp);
    kit.shade.mesh.position.z = .3;
  }

  // one run of frames: f(t ms) until it says it is done; skip: at once at its end
  function run(G, long, f, end) {
    let raf = 0, over = false, t0 = 0, res = null;
    const done = new Promise((r) => { res = r; });
    const finish = () => {
      if (over) return; over = true; cancelAnimationFrame(raf);
      try { end(); } finally {
        G.grp.removeFromParent(); G.w.dispose(); kit.seal.removeFromParent(); kit.stick.removeFromParent(); kit.drop.removeFromParent(); kit.shade.mesh.removeFromParent();
        desk()?.away(false);
        draw(); res();
      }
    };
    const step = (now) => {
      if (over) return;
      if (!page(G.side)) { finish(); return; }              // (the book gone from under it: a turn, the study, the window)
      t0 ||= now;
      // (a long wait for one frame, the machine busy, is not a jump in what is seen)
      step.t = Math.min(long, window.__sealHold ?? long, (step.t || 0) + Math.min(50, now - (step.last || now))); step.last = now;          // (__sealHold: for tests, held at that moment)
      window.__sealT = step.t;                        // (for tests)
      f(step.t);
      draw();
      if (step.t >= long) finish(); else raf = requestAnimationFrame(step);
    };
    return { done, skip: finish, start: () => { raf = requestAnimationFrame(step); }, at: (t) => { f(t); draw(); } };
  }

  // q: { side, x, y, size, W, H (the sheet's px), words }; on: { write(part of the words), land() the page's own takes over }
  function play(q, on) {
    let ctl = null, dead = false, res = null;
    const done = new Promise((r) => { res = r; });
    const stop = () => { if (ctl) ctl.skip(); else { dead = true; on.land(); res(); } };
    loadSeal().then(async (a) => {
      if (dead) return;
      const { seal, stick, drop, shade } = things(a);
      const G = ground(a, q);
      if (!G) { dead = true; on.land(); res(); return; }
      G.side = q.side;
      const D = a.meta.die, F = a.meta.drip, last = a.meta.frames - 1, press = last - F + 1;
      const full = a.heights[F - 1];
      const top = Math.max(...full) + .6, level = (s) => top + (D.field - top) * s;
      const found = home(G, true), from = found.desk ? { p: found.p.clone().add(SEAL), desk: true } : found;
      const sfrom = found.desk ? found.p.clone().add(STICKAT) : new THREE.Vector3(85, -(G.below + 40), 55);
      if (from.desk) desk().away(true);
      const tipAt = new THREE.Vector3(0, 0, STICK.tip), over = new THREE.Vector3(D.ox, D.oy, 24), there = new THREE.Vector3(D.ox, D.oy, 0);
      const stickQ = new THREE.Quaternion().setFromUnitVectors(Z, STICK.way), flat = LIE;
      const turnZ = new THREE.Quaternion().setFromAxisAngle(Z, D.rot), tipped = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, .35, 0).normalize(), .5).multiply(turnZ);
      const upright = new THREE.Quaternion();
      // (not seen before it comes into the window: put in the scene from the start, outside it)
      G.grp.add(stick, seal, drop, shade.mesh);
      const frame = (t) => {
        const come = part(t, ...AT.come), goS = part(t, ...AT.go), drip = clamp01((t - AT.drip[0]) / (AT.drip[1] - AT.drip[0]));
        // ---- the stick
        const stickOn = t < AT.go[1];
        if (stickOn) {
          const goes = t >= AT.go[0];
          stick.position.copy(goes ? way(tipAt, sfrom, goS, 30) : way(sfrom, tipAt, come, 30));
          // (the hand is never still: a little about the middle as it drips)
          if (!goes && drip > 0 && drip < 1) { stick.position.x += .8 * Math.sin(drip * 8.3); stick.position.y += .6 * Math.cos(drip * 6.1); }
          const k = from.desk ? (goes ? goS : 1 - come) : 0;
          stick.quaternion.copy(stickQ).slerp(flat, k);
        }
        stick.visible = stickOn;
        // ---- the drop falling from it
        let falling = null;
        for (const [when, x, y] of DROPS) {
          const lands = AT.drip[0] + when * (AT.drip[1] - AT.drip[0]) + 40, u = (t - (lands - 150)) / 150, g = (t - (lands - 330)) / 180;
          if (u >= 0 && u < 1) falling = [x * u, y * u, (STICK.tip - 1) * (1 - u * u) + 1, 1, 1 + .5 * u];
          else if (g >= 0 && g < 1 && !falling) falling = [0, 0, STICK.tip + 1.5 - 2.8 * g, .35 + .65 * g, 1 + .3 * g];
        }
        drop.visible = !!falling && stickOn;
        if (drop.visible) { drop.position.set(falling[0], falling[1], falling[2]); drop.scale.set(falling[3], falling[3], falling[3] * falling[4]); }
        // ---- the seal
        const s = part(t, ...AT.press), up = part(t, ...AT.lift), sealOn = t >= AT.near[0] && t < AT.away[1];
        seal.visible = sealOn;
        const cling = t >= AT.lift[0] && t < AT.lift[0] + 200 ? Math.sin(Math.PI * (t - AT.lift[0]) / 200) : 0;
        if (sealOn) {
          const near = part(t, ...AT.near), away = part(t, ...AT.away);
          const rest = from.desk ? from.p : from.p.clone().setZ(30);
          if (t < AT.press[0]) seal.position.copy(way(rest, over, near, 22));
          else if (t < AT.lift[0]) seal.position.set(D.ox, D.oy, over.z + (level(1) - over.z) * s);
          else if (t < AT.away[0]) seal.position.set(D.ox, D.oy, level(1) + (over.z - level(1)) * up * up);
          else seal.position.copy(way(over, rest, away, 22));
          // (tipped as it is carried, its side seen; upright as it comes down)
          const lean = t < AT.press[0] ? 1 - near : t >= AT.away[0] ? away : 0;
          seal.quaternion.copy(turnZ).slerp(from.desk ? upright : tipped, lean);
          if (cling) seal.rotateX(.03 * cling);
        }
        there.z = seal.position.z;
        // ---- the wax
        if (t < AT.lift[0]) {
          let fa, fb, m;
          if (t < AT.press[0]) { const f = drip * (F - 1); fa = Math.floor(f); fb = Math.min(F - 1, fa + 1); m = f - fa; }
          else { const f = F - 1 + s * press; fa = Math.min(last, Math.floor(f)); fb = Math.min(last, fa + 1); m = f - fa; }
          const A = a.heights[fa], B = a.heights[fb], grown = t < AT.press[0] ? clamp01(drip / .06) : 1;
          G.w.mesh.visible = drip > 0 && t >= AT.drip[0] + 30;
          G.w.shape((k) => (A[k] + (B[k] - A[k]) * m) * grown, G.e);
          G.w.paint(fa, fb, m);
        } else {
          G.w.paint(-1, -1, 0);
          const R = a.heights[last];
          // (as the seal leaves it, the wax under it clings and is drawn up a moment)
          G.w.shape((k) => { const X = (k % (GRID + 1)) / GRID - .5, Y = .5 - Math.floor(k / (GRID + 1)) / GRID, r = Math.hypot(X * a.meta.span - D.dx, Y * a.meta.span - D.dy) / D.a; return R[k] + (r < 1 ? 1.3 * cling * (1 - r * r) * (R[k] > .1 ? 1 : 0) : 0); }, G.e);
        }
        shadows(G, sealOn ? seal : null, stickOn ? stick : null);
        // ---- the words
        if (t >= AT.write[0]) on.write(clamp01((t - AT.write[0]) / (AT.write[1] - AT.write[0])));
      };
      frame(0);
      // (their shaders and pictures on the card before the first is seen)
      await compile(G.grp);
      if (dead) { G.grp.removeFromParent(); G.w.dispose(); desk()?.away(false); return; }
      ctl = run(G, LONG, frame, () => on.land());
      ctl.done.then(res);
      api.last = { at: ctl.at, G };
      ctl.start();
    }).catch((e) => { console.warn('seal:', e); stop(); });
    return { done, skip: stop };
  }
  // the seal taken off: the flake of wax bends up from one edge and is carried off past the window's foot
  function peel(q) {
    let ctl = null, dead = false, res = null, up_ = null;
    const done = new Promise((r) => { res = r; }), up = new Promise((r) => { up_ = r; });   // (up: the flake is in the air, the page's own seal may go)
    const stop = () => { if (ctl) ctl.skip(); else { dead = true; up_(); res(); } };
    let G = null;
    const ready = assets && api.got;
    const go = (a) => {
      if (dead) return;
      things(a);
      G = ground(a, q);
      if (!G) { dead = true; up_(); res(); return; }
      G.side = q.side;
      const R = a.heights[a.meta.frames - 1], span = a.meta.span, dir = [.62, .78];                  // (from its lower left corner up toward the upper right)
      const away = new THREE.Vector3(40, -(G.below + span), 40);
      const frame = (t) => {
        const bend = part(t, 0, 420), go_ = part(t, 300, 1100);
        G.w.paint(-1, -1, 0);
        G.w.shape((k) => R[k], G.e, (p, X, Y) => {
          // (s: how far along the way the peeling goes; what is behind the front bent up round it)
          const s = X * dir[0] + Y * dir[1], front = -span * .5 + span * .78 * bend, d = front - s, rad = 16;
          let [x, y, z] = p;
          if (d > 0) { const th = Math.min(1.9, d / rad), back = d - rad * Math.sin(th); x += dir[0] * back; y += dir[1] * back; z += rad * (1 - Math.cos(th)); }
          return [x + away.x * go_, y + away.y * go_, z + away.z * Math.sin(Math.PI * go_ * .7)];
        });
      };
      frame(0);
      ctl = run(G, 1100, frame, () => {});
      ctl.done.then(res);
      ctl.start();
      up_();
    };
    // (there at once if it was made already: the page's own seal is taken off it in the same frame)
    if (ready) go(api.got); else loadSeal().then(go).catch(() => stop());
    return { done, up, skip: stop };
  }
  const api = { play, peel, got: null, last: null, load: () => loadSeal().then((a) => { api.got = a; things(a); return a; }) };
  return api;
}

// ---------------------------------------------------------------- on the writing table
// kit: { LU, mat (shelf.js's dmat), canvas, texOf (T), once, own, redraw(), mm(X,Y,Z) }: the seal stood on its face, the stick lying by it
export function makeSealSet({ LU, canvas, T, own, redraw }) {
  const g = new THREE.Group();
  g.userData.ownShadow = true;
  const shade = makeSolidShadow({ LU, own }, 4, 16);
  shade.mesh.renderOrder = -6;
  let made = false, room = null, lamp = null;
  const cast = () => {
    if (!room || !made) return;
    const m = new THREE.Matrix4().compose(STICKAT, LIE, new THREE.Vector3(1, 1, 1));
    const lists = [...SEAL_SOLIDS.map((pts) => ({ pts: pts.map((p) => p.clone().add(SEAL)) })), { pts: STICK_SOLID.map((p) => p.clone().applyMatrix4(m)) }];
    shade.set(lists, lists[0].pts.slice(0, 16).map((p) => [p.x, p.y]), room, lamp);
  };
  g.userData.setLight = (r, l) => { room = r; lamp = l; cast(); };
  function need() {
    if (made) return false;
    made = true;
    loadSeal().then((a) => {
      const seal = new THREE.Mesh(a.geo, own(brass(LU, redraw))); seal.frustumCulled = false; seal.renderOrder = 4; seal.position.copy(SEAL);
      const stick = stickMesh(own(makePbrMat(LU, stickTex(canvas, T), { rough: .34, metal: 0, solid: true })));
      stick.position.copy(STICKAT); stick.quaternion.copy(LIE);
      stick.traverse((o) => { o.renderOrder = 4; });
      g.add(shade.mesh, seal, stick);
      cast(); redraw();
    }).catch(() => { made = false; });
    return true;
  }
  // (the brass, as it stands: where it is pressed)
  const stands = () => [new THREE.Vector3(SEAL.x - 13, SEAL.y - 13, 0), new THREE.Vector3(SEAL.x + 13, SEAL.y + 13, 104)];
  return { g, need, stands };
}
