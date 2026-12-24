// The small things on the desk that are not modelled elsewhere (shelf.js sets them on the wood): the
// reading glass and the brass candlestick (a Poly Haven scan, with its flame), and the shadows every
// desk thing casts: its own shape thrown along the light (cast, below). Made in mm (x across, y
// back, z up off the desk) as the thing is made. (The letter, pens, inkwell, compass, dividers and
// teacup of the earlier desk were taken away: only useful things lie on it now.)
import * as THREE from './vendor/three.module.js';
import { makeFlame } from './flame.js?v=1798069961';
import { pbrCanvas } from './pbr.js?v=1798069961';
import { loadGLB } from './glb.js?v=1798069961';
import { makePbrMat, loadPbrTex, lampShare } from './pbr_mat.js?v=1798069961';

const V2 = (a) => a.map(([r, h]) => new THREE.Vector2(r, h));

// kit: shelf.js's { mat, T, canvas, grain, gold, rng, once, own (a material of its own), LU }
export function deskProps(kit) {
  const { mat, T, canvas, grain, gold, rng, once } = kit;
  const mesh = (g, geo, m, order = 4) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; g.add(o); return o; };
  const flat = (key, rgb, o) => once('flat|' + key, () => { const [c, x] = canvas(8, 8, 1); x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, 8, 8); return mat(T(c), { ...o, solid: true }); });
  const brassTex = () => once('propBrass', () => {
    const scanned = pbrCanvas('brass', { w: 256, h: 256, tint: [226, 184, 110], tintAlpha: .42, contrast: 1.04 });
    if (scanned) return T(scanned, { repeat: true });
    const [c, x] = canvas(128, 128, 1), r = rng(311);
    x.fillStyle = 'rgb(176,136,70)'; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 260; i++) { x.fillStyle = r() < .65 ? `rgba(70,45,15,${.06 + r() * .2})` : `rgba(255,232,170,${.05 + r() * .16})`; x.beginPath(); x.ellipse(r() * 128, r() * 128, 1 + r() * 9, .6 + r() * 4, r() * 3, 0, 7); x.fill(); }
    grain(x, 128, 128, 16);
    return T(c, { repeat: true });
  });
  const brass = once('propBrassM', () => mat(brassTex(), { k: .5, lo: .35, gloss: 1, rough: .26, metal: 1, solid: true }));
  const ebony = flat('ebony', '24,16,12', { k: .5, lo: .35, gloss: 1, rough: .12, f0: .05 });
  // -------------------------------------------------------------- their shadows
  // a thing's shadow on the desk: its own shape cast along the light (the room's, from a window up to
  // the left in front: a direction; the lamp's: a point), softer the higher it is cast from, faint
  // through glass, darker where the thing touches. One picture, the room's in red and the lamp's in
  // green, shown by whether the lamp is lit. All in the thing's own mm; at: the plane it falls on
  function cast(g, room, lamp, meshes = null, at = 0) {
    const tris = [], list = meshes || [];
    if (!meshes) g.traverse((o) => { if (o.isMesh && !o.userData.isShadow) list.push(o); });
    const v = new THREE.Vector3();
    for (const m of list) {
      const rel = new THREE.Matrix4();
      for (let o = m; o && o !== g; o = o.parent) { if (o.matrixAutoUpdate) o.updateMatrix(); rel.premultiply(o.matrix); }
      const geo = m.userData.shadowGeo || m.geometry, pos = geo.attributes.position, idx = geo.index;
      const glass = !!m.material.uniforms?.glassy?.value, pts = [];
      for (let i = 0; i < pos.count; i++) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(rel).clone());
      for (let i = 0, n = idx ? idx.count : pos.count; i + 2 < n; i += 3) {
        const t = [0, 1, 2].map((j) => pts[idx ? idx.getX(i + j) : i + j]);
        tris.push({ t, glass, top: Math.max(t[0].z, t[1].z, t[2].z) - at, mid: (t[0].z + t[1].z + t[2].z) / 3 - at });
      }
    }
    if (!tris.length) return;
    const up = (p) => Math.max(0, p.z - at);
    const down = (p) => [p.x, p.y];
    const byRoom = (p) => [p.x - room.x / room.z * up(p), p.y - room.y / room.z * up(p)];
    // (a point near the bulb's height would be cast off to the horizon: held below it)
    const byLamp = lamp && lamp.z > at + 20 ? (p) => { const k = (lamp.z - at) / (lamp.z - at - Math.min(up(p), (lamp.z - at) * .62)); return [lamp.x + (p.x - lamp.x) * k, lamp.y + (p.y - lamp.y) * k]; } : byRoom;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { t } of tris) for (const p of t) for (const q of [down(p), byRoom(p), byLamp(p)]) {
      if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
    }
    x0 -= 16; y0 -= 16; x1 += 16; y1 += 16;
    const w = x1 - x0, h = y1 - y0, res = Math.min(2, 1100 / Math.max(w, h));
    // the triangles chosen, projected, filled as one shape (each wound the same way)
    // (sixty a path: a path's cost grows faster than what is in it, see watch.js bakeShadow; the hairline closes the seams between them)
    const fill = (x, project, pick) => {
      let n = 0;
      x.strokeStyle = x.fillStyle; x.lineWidth = .7 / res;
      const put = () => { x.fill(); x.stroke(); n = 0; };
      for (const tr of tris) {
        if (!pick(tr)) continue;
        const [a, b, c] = tr.t.map((p) => { const q = project(p); return [q[0] - x0, y1 - q[1]]; });
        const s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(s) < 1e-4) continue;
        if (!n) x.beginPath();
        x.moveTo(...a); x.lineTo(...(s > 0 ? b : c)); x.lineTo(...(s > 0 ? c : b)); x.closePath();
        if (++n === 60) put();
      }
      if (n) put();
    };
    // light left on the plane (white: all of it), a layer for each height it is cast from
    const lit = (project, soft) => {
      const [c, x] = canvas(w, h, res);
      x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
      const layer = (proj, blur, pick, ink) => {
        const [l, y] = canvas(w, h, res);
        y.fillStyle = '#fff'; y.fillRect(0, 0, w, h);
        y.fillStyle = `rgb(${255 - (255 - ink) * .26 | 0},${255 - (255 - ink) * .26 | 0},${255 - (255 - ink) * .26 | 0})`; fill(y, proj, (t) => t.glass && pick(t));
        y.fillStyle = `rgb(${ink},${ink},${ink})`; fill(y, proj, (t) => !t.glass && pick(t));
        x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'darken'; x.filter = `blur(${blur * res}px)`; x.drawImage(l, 0, 0); x.restore();
      };
      layer(project, 1.2 * soft, (t) => t.mid <= 16, 8);
      layer(project, 2.8 * soft, (t) => t.mid > 16 && t.mid <= 55, 42);
      layer(project, 6.5 * soft, (t) => t.mid > 55, 88);
      layer(down, 2.2, (t) => t.top < 9, 14);             // (where it touches)
      return x.getImageData(0, 0, c.width, c.height);
    };
    const a = lit(byRoom, 1.25), b = lit(byLamp, .85);
    for (let i = 0; i < a.data.length; i += 4) a.data[i + 1] = b.data[i];
    const out = document.createElement('canvas'); out.width = a.width; out.height = a.height;
    out.getContext('2d').putImageData(a, 0, 0);
    const geo = new THREE.PlaneGeometry(w, h).translate((x0 + x1) / 2, (y0 + y1) / 2, at + .2);
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const m = kit.own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { map: { value: T(out) }, ...kit.LU },
      vertexShader: 'varying vec2 vUv; varying vec3 vW; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      // (each light's own shadow, as deep as that light's part of all there is where it falls)
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vW;
        ${lampShare()}
        void main() {
          vec2 l = 1.0 - texture2D(map, vUv).rg; float k = lampShare(vW);
          float d = 1.0 - (1.0 - l.g * k) * (1.0 - l.r * 0.78 * (1.0 - k));
          if (d < 0.004) discard;
          gl_FragColor = vec4(0.0, 0.0, 0.0, d);
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    mesh(g, geo, m, at ? 5 : -6).userData.isShadow = true;   // (cast onto a thing: drawn after it)
  }
  // a thing cast onto the desk, and onto what it lies on (userData.onto: that thing's height)
  function shadows(g, room, lamp) {
    cast(g, room, lamp);
    for (const o of [...g.children]) {
      if (o.userData.onto === undefined) continue;
      const own = []; o.traverse((m) => { if (m.isMesh) own.push(m); });
      cast(g, room, lamp, own, o.userData.onto);
    }
  }

  // -------------------------------------------------------------- a reading glass
  function lens() {
    const g = new THREE.Group();
    mesh(g, new THREE.TorusGeometry(34, 3.4, 14, 72).translate(0, 0, 6), brass);
    mesh(g, new THREE.TorusGeometry(31.4, 1.1, 8, 72).translate(0, 0, 8.6), brass);
    const clear = once('glassLens', () => { const [c, x] = canvas(4, 4, 1); x.fillStyle = 'rgba(120,150,140,.08)'; x.fillRect(0, 0, 4, 4); const m = mat(T(c), { k: 0, lo: 1, gloss: 1.8, rough: .02, f0: .07, glass: true }); m.depthWrite = false; return m; });
    mesh(g, new THREE.SphereGeometry(110, 48, 8, 0, Math.PI * 2, 0, Math.asin(31.6 / 110)).rotateX(Math.PI / 2).translate(0, 0, 10 - 110 * Math.cos(Math.asin(31.6 / 110))), clear, 6);
    const grip = new THREE.Group();
    mesh(grip, new THREE.LatheGeometry(V2([[0, 36], [5, 36], [6, 39], [4, 42], [5, 45], [0, 45]]), 24), brass);
    mesh(grip, new THREE.LatheGeometry(V2([[0, 45], [4.4, 45], [5.8, 62], [6.8, 90], [5.6, 112], [4.4, 118], [0, 118]]), 24), ebony);
    mesh(grip, new THREE.LatheGeometry(V2([[0, 118], [4.8, 118], [5.2, 121], [3.4, 124], [0, 125]]), 24), brass);
    grip.position.z = 6; grip.rotation.z = Math.PI; g.add(grip);
    return g;
  }

  // -------------------------------------------------------------- movable Austrian brass candlestick (ISSUE-09)
  // Real Poly Haven CC0 photogrammetry museum scan (brass_candleholder_01: chased guilloché antique
  // brass candlestick + melted beeswax taper, 1K diffuse + OpenGL tangent normal + ARM metallic/rough/AO)
  // paired with a flame that moves as a candle's does (flame.js) & warm subsurface wax glow!
  function candle() {
    const g = new THREE.Group();
    const notify = () => document.dispatchEvent(new Event('parrotchange'));

    // Grounded soft contact shadow right under the round chased brass foot (sync frame 0!)
    const shadowM = once('deskCandleShadow', () => {
      const [c, x] = canvas(128, 128, 1);
      const sg = x.createRadialGradient(64, 64, 12, 64, 64, 60);
      sg.addColorStop(0, 'rgba(6, 3, 2, 0.60)');
      sg.addColorStop(0.58, 'rgba(6, 3, 2, 0.28)');
      sg.addColorStop(1, 'rgba(6, 3, 2, 0.0)');
      x.fillStyle = sg; x.fillRect(0, 0, 128, 128);
      const m = mat(T(c), { k: 0, lo: 1 }); m.depthWrite = false; return m;
    });
    const sh = mesh(g, new THREE.CircleGeometry(38, 36).translate(0, 0, 0.2), shadowM, 1);
    sh.userData.isShadow = true;

    const candleMat = once('scannedCandlePBR', () => {
      const diff = loadPbrTex('assets/polyhaven/brass_candleholders/textures/brass_candleholders_01_diff_1k.jpg', { onLoad: notify });
      const nor = loadPbrTex('assets/polyhaven/brass_candleholders/textures/brass_candleholders_01_nor_gl_1k.jpg', { normal: true, onLoad: notify });
      const arm = loadPbrTex('assets/polyhaven/brass_candleholders/textures/brass_candleholders_01_arm_1k.jpg', { onLoad: notify });
      return kit.own(makePbrMat(kit.LU, diff, {
        norMap: nor, norGL: true, armMap: arm,
        tint: [1.34, 1.14, 0.86],
        // (box: all metal, it showed only what little the dim room gave back — a black stick under
        // its own flame: a broad soft light mirrored in it, as in the other brass)
        metal: 1.0, rough: 0.94, aoStr: 0.92, norStr: 1.15, sss: 0.52, box: 0.7,
      }));
    });

    const modelRoot = new THREE.Group();
    g.add(modelRoot);
    loadGLB('assets/models/candle_scanned.glb?v=2').then(({ parts }) => {
      for (const { geo } of parts) {
        const o = new THREE.Mesh(geo, candleMat);
        o.frustumCulled = true;
        o.renderOrder = 4;
        modelRoot.add(o);
      }
      g.userData.loaded = true;
      notify();
    }).catch((err) => console.warn('candle_scanned.glb load failed:', err));

    // the flame, rooted just under the wick's tip (flame.js)
    const flame = makeFlame([0, 0.3, 179]);
    kit.own(flame.mat);
    flame.mesh.renderOrder = 6;
    flame.mesh.userData.isShadow = true;
    g.add(flame.mesh);
    g.userData.flame = flame;
    g.userData.flameZ = 192;
    return g;
  }

  return { lens, candle, shadows };
}
