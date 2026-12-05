// The things that lie on a Victorian writing desk, beside the books (shelf.js sets them on the wood
// where there is room): a letter sealed in red wax with a dip pen across it, a brass pocket compass
// open, a pair of dividers, a cut-glass inkwell with its quill, a reading glass. Each made in mm (x
// across, y back, z up off the desk) as the thing is made; its shadow its own shape cast along the
// light (cast, below).
import * as THREE from './vendor/three.module.js';

const V2 = (a) => a.map(([r, h]) => new THREE.Vector2(r, h));
// turned about the upright axis
const lathe = (profile, seg = 40) => { const g = new THREE.LatheGeometry(V2(profile), seg); g.rotateX(Math.PI / 2); return g; };

// kit: shelf.js's { mat, T, canvas, grain, gold, rng, once, own (a material of its own), LU }
export function deskProps(kit) {
  const { mat, T, canvas, grain, gold, rng, once } = kit;
  const mesh = (g, geo, m, order = 4) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; g.add(o); return o; };
  const flat = (key, rgb, o) => once('flat|' + key, () => { const [c, x] = canvas(8, 8, 1); x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, 8, 8); return mat(T(c), o); });
  const brassTex = () => once('propBrass', () => {
    const [c, x] = canvas(128, 128, 1), r = rng(311);
    x.fillStyle = 'rgb(176,136,70)'; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 260; i++) { x.fillStyle = r() < .65 ? `rgba(70,45,15,${.06 + r() * .2})` : `rgba(255,232,170,${.05 + r() * .16})`; x.beginPath(); x.ellipse(r() * 128, r() * 128, 1 + r() * 9, .6 + r() * 4, r() * 3, 0, 7); x.fill(); }
    grain(x, 128, 128, 16);
    return T(c, { repeat: true });
  });
  const brass = once('propBrassM', () => mat(brassTex(), { k: .5, lo: .35, gloss: 1, rough: .26, metal: 1 }));
  const steel = flat('steel', '150,148,140', { k: .5, lo: .35, gloss: 1, rough: .2, metal: 1 });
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
    const fill = (x, project, pick) => {
      x.beginPath();
      for (const tr of tris) {
        if (!pick(tr)) continue;
        const [a, b, c] = tr.t.map((p) => { const q = project(p); return [q[0] - x0, y1 - q[1]]; });
        const s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(s) < 1e-4) continue;
        x.moveTo(...a); x.lineTo(...(s > 0 ? b : c)); x.lineTo(...(s > 0 ? c : b)); x.closePath();
      }
      x.fill();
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
      uniforms: { map: { value: T(out) }, lampS: kit.LU.lampS },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform vec4 lampS; varying vec2 vUv;
        void main() { vec2 l = texture2D(map, vUv).rg; float on = step(0.5, lampS.w); float d = (1.0 - mix(l.r, l.g, on)) * mix(0.78, 0.84, on); if (d < 0.004) discard; gl_FragColor = vec4(0.0, 0.0, 0.0, d); }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    mesh(g, geo, m, at ? 5 : -6).userData.isShadow = true;   // (on the letter: drawn after it)
  }
  // a thing cast onto the desk, and onto what it lies on (userData.onto: the pen on the letter)
  function shadows(g, room, lamp) {
    cast(g, room, lamp);
    for (const o of [...g.children]) {
      if (o.userData.onto === undefined) continue;
      const own = []; o.traverse((m) => { if (m.isMesh) own.push(m); });
      cast(g, room, lamp, own, o.userData.onto);
    }
  }

  // -------------------------------------------------------------- a sealed letter, a pen across it
  function letter() {
    const g = new THREE.Group(), W = 150, H = 98;
    const [c, x] = canvas(W, H, 5), r = rng(1871);
    x.fillStyle = 'rgb(200,176,132)'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(${r() < .5 ? '110,80,40' : '230,212,170'},${r() * .1})`; x.beginPath(); x.ellipse(r() * W, r() * H, 3 + r() * 26, 2 + r() * 16, r() * 3, 0, 7); x.fill(); }
    // (the envelope's folded flaps, from the corners to under the seal; a crease's light and shade)
    const mid = [W * .5, H * .52];
    for (const [a, b] of [[[0, 0], mid], [[W, 0], mid], [[0, H], [W * .4, H * .46]], [[W, H], [W * .6, H * .46]]]) {
      x.strokeStyle = 'rgba(92,64,30,.42)'; x.lineWidth = .45; x.beginPath(); x.moveTo(...a); x.quadraticCurveTo((a[0] + b[0]) / 2 + (r() - .5) * 3, (a[1] + b[1]) / 2 + (r() - .5) * 3, ...b); x.stroke();
      x.strokeStyle = 'rgba(244,228,186,.45)'; x.lineWidth = .35; x.beginPath(); x.moveTo(a[0], a[1] + .55); x.lineTo(b[0], b[1] + .55); x.stroke();
    }
    // postmarks, a hand-struck box, the address in a running hand
    x.strokeStyle = 'rgba(38,28,22,.55)'; x.fillStyle = 'rgba(38,28,22,.55)';
    for (const [px, py, R] of [[27, 20, 12.5], [49, 27, 11]]) {
      x.lineWidth = .6; x.beginPath(); x.arc(px, py, R, 0, 7); x.stroke(); x.lineWidth = .3; x.beginPath(); x.arc(px, py, R * .66, 0, 7); x.stroke();
      x.font = `600 ${R * .26}px Baskerville, serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      const word = px < 40 ? 'LONDON · E.C. · 1871 · ' : 'PAID · AU 14 · ';
      [...word].forEach((ch, i) => { const a = i / word.length * Math.PI * 2; x.save(); x.translate(px + Math.cos(a) * R * .83, py + Math.sin(a) * R * .83); x.rotate(a + Math.PI / 2); x.fillText(ch, 0, 0); x.restore(); });
    }
    x.lineWidth = .8; x.strokeRect(112, 9, 22, 15); x.font = '600 9px Baskerville, serif'; x.textAlign = 'center'; x.fillText('P.P.', 123, 17.5);
    x.save(); x.translate(W * .52, H * .79); x.rotate(-.035); x.fillStyle = 'rgba(52,30,16,.82)';
    x.font = 'italic 8.5px "Snell Roundhand", "Zapfino", cursive'; x.fillText('J. Seymour, Esquire', 0, 0);
    x.font = 'italic 6.4px "Snell Roundhand", cursive'; x.fillText('Fachongle Isaf, Pembrokeshire', 8, 10); x.restore();
    for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(24,14,30,${.25 + r() * .5})`; x.beginPath(); x.arc(W * .8 + (r() - .5) * r() * 30, H * .36 + (r() - .5) * r() * 22, .2 + r() ** 3 * 1.6, 0, 7); x.fill(); }
    for (let i = 0; i < 4; i++) { const v = x.createLinearGradient(...[[0, 0, 7, 0], [W, 0, W - 7, 0], [0, 0, 0, 7], [0, H, 0, H - 7]][i]); v.addColorStop(0, 'rgba(100,66,26,.4)'); v.addColorStop(1, 'rgba(100,66,26,0)'); x.fillStyle = v; x.fillRect(0, 0, W, H); }
    grain(x, W, H, 13);
    const paper = mat(T(c), { k: .5, lo: .4, gloss: .25, rough: .7 });
    // (lying not quite flat: a corner and the middle lifted by the seal's fold)
    const face = new THREE.PlaneGeometry(W, H, 24, 16), p = face.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i) / W + .5, py = p.getY(i) / H + .5;
      p.setZ(i, 1.5 + 2.6 * Math.max(0, px - .72) ** 2 * Math.max(0, py - .6) * 20 + .7 * Math.exp(-((px - .5) ** 2 + (py - .48) ** 2) * 40));
    }
    face.computeVertexNormals();
    const uv = face.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    mesh(g, face, paper);
    mesh(g, new THREE.BoxGeometry(W - .4, H - .4, 1.4).translate(0, 0, .75), flat('letterEdge', '168,146,108', { k: .5, lo: .4 }));
    // the seal: a pool of red wax, its edge as it ran, pressed with a monogram in a beaded ring
    {
      const [sc, sx] = canvas(32, 32, 8);
      sx.fillStyle = 'rgb(112,18,14)'; sx.fillRect(0, 0, 32, 32);
      sx.strokeStyle = 'rgba(52,4,2,.75)'; sx.lineWidth = 1.1; sx.beginPath(); sx.arc(16, 16, 9.6, 0, 7); sx.stroke();
      sx.strokeStyle = 'rgba(190,70,52,.55)'; sx.lineWidth = .5; sx.beginPath(); sx.arc(16.3, 16.3, 8.4, 0, 7); sx.stroke();
      for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; sx.fillStyle = 'rgba(168,48,36,.8)'; sx.beginPath(); sx.arc(16 + Math.cos(a) * 10.9, 16 + Math.sin(a) * 10.9, .55, 0, 7); sx.fill(); }
      sx.font = '600 11.5px Baskerville, serif'; sx.textAlign = 'center'; sx.textBaseline = 'middle';
      sx.fillStyle = 'rgba(48,2,0,.85)'; sx.fillText('S', 16.4, 16.9); sx.fillStyle = 'rgba(176,52,38,.9)'; sx.fillText('S', 15.8, 16.2);
      grain(sx, 32, 32, 10);
      const wax = mat(T(sc), { k: .55, lo: .35, gloss: 1, rough: .2, f0: .05, bump: 2.2 });
      const dome = new THREE.CylinderGeometry(1, 1.04, 1, 72, 6), q = dome.attributes.position, ru = [];
      for (let i = 0; i <= 72; i++) { const a = i / 72 * Math.PI * 2; ru.push(13.5 * (1 + .09 * Math.sin(a * 3 + 1.4) + .05 * Math.sin(a * 7) + .1 * Math.max(0, Math.cos(a - 4.1)) ** 12)); }
      dome.rotateX(Math.PI / 2);
      for (let i = 0; i < q.count; i++) {
        const px = q.getX(i), py = q.getY(i), pz = q.getZ(i), rr = Math.hypot(px, py);
        const a = (Math.atan2(py, px) + Math.PI * 2) % (Math.PI * 2), R = ru[Math.round(a / (Math.PI * 2) * 72)];
        const top = pz > 0, k = rr * R;
        // (a raised lip round the pressed middle)
        const h = top ? 3.4 - 1.5 * Math.exp(-((k / 9) ** 6)) + 1.1 * Math.exp(-(((k - 11.2) / 1.5) ** 2)) - 2.4 * Math.max(0, rr - .86) / .14 : 0;
        q.setXYZ(i, px * R, py * R, top ? h : 0);
      }
      dome.computeVertexNormals();
      const du = dome.attributes.uv; for (let i = 0; i < du.count; i++) du.setXY(i, .5 + q.getX(i) / 30, .5 - q.getY(i) / 30);
      const seal = mesh(g, dome, wax); seal.position.set(-1, -3, 1.9);
    }
    // the pen laid across: an ebony holder, a brass ferrule, its nib
    {
      const pen = new THREE.Group();
      const body = [[0, -92], [1.2, -91], [2.2, -86], [3.2, -60], [4, -20], [4.3, 8], [3.9, 20], [4, 22], [0, 22]];
      const gh = new THREE.LatheGeometry(V2(body), 24); mesh(pen, gh, ebony);
      mesh(pen, new THREE.LatheGeometry(V2([[0, 22], [4.5, 22], [4.7, 24], [4.5, 25], [4.4, 37], [4.8, 38.5], [4.4, 40], [0, 40]]), 24), brass);
      mesh(pen, new THREE.LatheGeometry(V2([[0, -93], [1.6, -92], [1, -90.5], [0, -90]]), 16), brass);
      // (the nib: a bent sheet narrowing to its point)
      const nib = new THREE.PlaneGeometry(1, 1, 6, 16), n = nib.attributes.position;
      for (let i = 0; i < n.count; i++) {
        const u = n.getX(i) * 2, t = n.getY(i) + .5;             // across -1..1, along 0..1
        const w = 3.4 * (t < .45 ? 1 + .18 * Math.sin(t / .45 * Math.PI) : Math.max(.03, 1 - (t - .45) / .55) ** .85);
        n.setXYZ(i, u * w, 40 + t * 26, -(u * u) * w * .5 + 1.2);
      }
      nib.computeVertexNormals();
      mesh(pen, nib, mat(brassTex(), { k: .5, lo: .4, gloss: 1, rough: .2, metal: 1, side: THREE.DoubleSide }));
      mesh(pen, new THREE.BoxGeometry(.35, 12, .2).translate(0, 58, 2.1), ebony);
      pen.rotation.set(0, 0, -1.75); pen.position.set(30, -33, 7.4);
      pen.userData.onto = 2.4;                            // (its shadow on the letter as well)
      g.add(pen);
    }
    return g;
  }

  // -------------------------------------------------------------- a pocket compass, its lid open
  function compass() {
    const g = new THREE.Group();
    mesh(g, lathe([[0, 0], [24, 0], [27, 1.5], [28, 4], [27.6, 10], [28.6, 11], [28.4, 13.4], [26.6, 14.4], [24.8, 13.6], [24.4, 9], [0, 9]], 56), brass);
    const [c, x] = canvas(50, 50, 6);
    x.fillStyle = 'rgb(222,208,170)'; x.beginPath(); x.arc(25, 25, 25, 0, 7); x.fill();
    x.strokeStyle = 'rgba(40,28,14,.85)'; x.lineWidth = .35;
    for (const R of [23.6, 19.6]) { x.beginPath(); x.arc(25, 25, R, 0, 7); x.stroke(); }
    for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, l = i % 9 ? 1.2 : 2.6; x.beginPath(); x.moveTo(25 + Math.cos(a) * 23.6, 25 + Math.sin(a) * 23.6); x.lineTo(25 + Math.cos(a) * (23.6 - l), 25 + Math.sin(a) * (23.6 - l)); x.stroke(); }
    const point = (a, R, w, fill) => { x.save(); x.translate(25, 25); x.rotate(a); x.fillStyle = fill; x.beginPath(); x.moveTo(0, -R); x.lineTo(w, -w); x.lineTo(0, 0); x.closePath(); x.fill(); x.stroke(); x.fillStyle = 'rgb(222,208,170)'; x.beginPath(); x.moveTo(0, -R); x.lineTo(-w, -w); x.lineTo(0, 0); x.closePath(); x.fill(); x.stroke(); x.restore(); };
    for (let i = 0; i < 8; i++) point(i * Math.PI / 4 + Math.PI / 8, 11, 1.8, 'rgb(92,66,38)');
    for (let i = 0; i < 4; i++) point(i * Math.PI / 2 + Math.PI / 4, 14, 2.6, 'rgb(112,30,20)');
    for (let i = 0; i < 4; i++) point(i * Math.PI / 2, 18, 3.2, 'rgb(34,24,14)');
    x.fillStyle = 'rgb(36,24,12)'; x.font = '600 4.6px Baskerville, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    ['N', 'E', 'S', 'W'].forEach((s, i) => { const a = i * Math.PI / 2 - Math.PI / 2; x.fillText(s, 25 + Math.cos(a) * 21.6, 25 + Math.sin(a) * 21.6); });
    grain(x, 50, 50, 8);
    const dial = new THREE.CircleGeometry(24.4, 56).translate(0, 0, 9.2);
    const du = dial.attributes.uv; for (let i = 0; i < du.count; i++) du.setY(i, 1 - du.getY(i));
    mesh(g, dial, mat(T(c), { k: .45, lo: .45 }));
    // the needle on its pivot, blued steel and gilt
    const needle = new THREE.Group();
    for (const [dir, m] of [[1, flat('blued', '38,46,92', { k: .5, lo: .4, gloss: 1, rough: .18, metal: .8 })], [-1, brass]]) {
      const s = new THREE.Shape(); s.moveTo(0, 20 * dir); s.lineTo(2.1, 0); s.lineTo(-2.1, 0); s.closePath();
      mesh(needle, new THREE.ExtrudeGeometry(s, { depth: .5, bevelEnabled: false }), m);
    }
    mesh(needle, lathe([[0, 0], [2.2, 0], [2, 1.2], [.8, 2], [0, 2.1]], 20), brass);
    needle.position.z = 10.4; needle.rotation.z = .42; g.add(needle);
    // its glass: only what it mirrors
    const clear = once('glassClear', () => { const [cc, xx] = canvas(4, 4, 1); xx.fillStyle = 'rgba(8,10,10,.05)'; xx.fillRect(0, 0, 4, 4); const m = mat(T(cc), { k: 0, lo: 1, gloss: 1.6, rough: .03, f0: .06, glass: true }); m.depthWrite = false; return m; });
    const dome = new THREE.SphereGeometry(60, 40, 8, 0, Math.PI * 2, 0, Math.asin(24.6 / 60)).rotateX(Math.PI / 2).translate(0, 0, 13.4 - 60 * Math.cos(Math.asin(24.6 / 60)));
    mesh(g, dome, clear, 6);
    // the lid, hinged at the back, standing open
    const lid = new THREE.Group();
    mesh(lid, lathe([[0, 6.4], [25, 6], [27.4, 4.6], [28.4, 2.4], [28.2, 0], [26.4, 0], [25.8, 2.6], [0, 3.4]], 56), brass);
    // (inside it, engraved: its rings and its maker)
    const lidIn = once('lidIn', () => {
      const [cc, xx] = canvas(52, 52, 6);
      xx.fillStyle = 'rgb(178,150,92)'; xx.fillRect(0, 0, 52, 52);
      xx.strokeStyle = 'rgba(66,44,14,.7)'; for (const [R, w] of [[24.4, .5], [22.8, .25], [13, .22], [3, .3]]) { xx.lineWidth = w; xx.beginPath(); xx.arc(26, 26, R, 0, 7); xx.stroke(); }
      for (let i = 0; i < 120; i++) { const a = i / 120 * Math.PI * 2; xx.lineWidth = .18; xx.beginPath(); xx.moveTo(26 + Math.cos(a) * 22.8, 26 + Math.sin(a) * 22.8); xx.lineTo(26 + Math.cos(a) * 24.4, 26 + Math.sin(a) * 24.4); xx.stroke(); }
      xx.fillStyle = 'rgba(62,40,12,.85)'; xx.textAlign = 'center'; xx.textBaseline = 'middle';
      const arc = (text, R, a0, step, flip) => [...text].forEach((ch, i) => { const a = a0 + (i - (text.length - 1) / 2) * step; xx.save(); xx.translate(26 + Math.cos(a) * R, 26 + Math.sin(a) * R); xx.rotate(a + (flip ? -Math.PI / 2 : Math.PI / 2)); xx.fillText(ch, 0, 0); xx.restore(); });
      xx.font = '600 3.4px Baskerville, serif'; arc('TROUGHTON & SIMMS', 18, -Math.PI / 2, .17, false); arc('LONDON · 1868', 18, Math.PI / 2, -.17, true);
      xx.font = 'italic 4px "Snell Roundhand", cursive'; xx.fillText('to J. S.', 26, 31);
      xx.beginPath(); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, R = i % 2 ? 3.4 : 8; const p = [26 + Math.cos(a) * R, 22 + Math.sin(a) * R * .8]; i ? xx.lineTo(...p) : xx.moveTo(...p); } xx.closePath(); xx.lineWidth = .3; xx.stroke();
      grain(xx, 52, 52, 14);
      return mat(T(cc), { k: .5, lo: .4, gloss: .7, rough: .16, metal: .75, bump: .6 });
    });
    const inside = new THREE.CircleGeometry(25.6, 48), iu = inside.attributes.uv;
    for (let i = 0; i < iu.count; i++) iu.setY(i, 1 - iu.getY(i));
    mesh(lid, inside.rotateX(Math.PI).translate(0, 0, 2.2), lidIn);
    lid.position.set(0, 28, 13.6); lid.rotation.x = -1.85;
    lid.children.forEach((m) => m.geometry.translate(0, -28, 0));
    g.add(lid);
    mesh(g, new THREE.TorusGeometry(6, 1.5, 10, 28).rotateX(.18).translate(0, -34.5, 8), brass);
    mesh(g, lathe([[0, 0], [3.4, 0], [3.8, 3], [2.2, 4.4], [0, 4.8]], 20).rotateX(Math.PI / 2).translate(0, -27.6, 8), brass);
    mesh(g, new THREE.CylinderGeometry(2.1, 2.1, 20, 16).rotateZ(Math.PI / 2).translate(0, 28, 13.2), brass);
    return g;
  }

  // -------------------------------------------------------------- a pair of dividers, lying open
  function dividers() {
    const g = new THREE.Group();
    const leg = (a) => {
      const l = new THREE.Group();
      const body = new THREE.LatheGeometry(V2([[0, 0], [4, 0], [4.4, -6], [3.2, -14], [3, -62], [3.8, -64], [3.8, -68], [2.2, -70], [0, -70]]), 16);
      mesh(l, body.translate(0, 0, 4.2), brass);
      mesh(l, new THREE.LatheGeometry(V2([[0, -70], [2, -70], [1.6, -84], [.8, -104], [.1, -120], [0, -120]]), 12).translate(0, 0, 3.4), steel);
      l.rotation.z = a; return l;
    };
    g.add(leg(.2), leg(-.2));
    const head = (z, r) => mesh(g, lathe([[0, 0], [r, 0], [r + .6, 1], [r, 2], [0, 2.4]], 32).translate(0, 0, z), brass);
    head(1.2, 9); head(7.4, 7.4);
    mesh(g, lathe([[0, 0], [2.6, 0], [2.4, 1.2], [0, 1.6]], 16).translate(0, 0, 9.6), steel);
    mesh(g, new THREE.LatheGeometry(V2([[0, 0], [3.4, 0], [3.4, 3], [2, 4], [2, 9], [4.6, 11], [4.4, 17], [2.4, 19], [0, 19.4]]), 24).translate(0, 7, 4.6), brass);
    return g;
  }

  // -------------------------------------------------------------- a cut-glass inkwell and its quill
  function inkwell() {
    const g = new THREE.Group();
    // (an eight-sided body of cut glass, its shoulder cut in facets: each facet catches the room
    // its own way; the ink standing in it)
    const cut = (profile, twist = 0) => { const geo = lathe(profile, 8).toNonIndexed(); geo.rotateZ(Math.PI / 8 + twist); geo.computeVertexNormals(); return geo; };
    mesh(g, cut([[0, 5], [20, 5], [20, 25], [0, 25]]), flat('inkBody', '12,9,24', { k: .5, lo: .35, gloss: .8, rough: .08 }), 4);
    const glassM = once('inkGlass', () => { const [cc, xx] = canvas(64, 64, 2); xx.fillStyle = 'rgba(52,78,84,.16)'; xx.fillRect(0, 0, 64, 64);
      // (cut flutes down each facet, a star of fine cuts)
      xx.strokeStyle = 'rgba(214,236,240,.3)'; xx.lineWidth = .7; for (let i = 2; i < 64; i += 8) { xx.beginPath(); xx.moveTo(i, 4); xx.lineTo(i + 3, 60); xx.moveTo(i + 6, 4); xx.lineTo(i + 3, 60); xx.stroke(); }
      const m = mat(T(cc, { repeat: true }), { k: .35, lo: .55, gloss: 2.6, rough: .03, f0: .12, glass: true }); m.depthWrite = false; return m; });
    mesh(g, cut([[0, 1], [23, 1], [27, 4], [27, 27], [24, 33], [18, 37.5], [17, 40.5], [0, 40.5]]), glassM, 5);
    // (its cut edges, bright)
    const edge = once('inkEdge', () => { const [cc, xx] = canvas(4, 4, 1); xx.fillStyle = 'rgba(200,226,232,.34)'; xx.fillRect(0, 0, 4, 4); const m = mat(T(cc), { k: .2, lo: .7, gloss: 3, rough: .02, f0: .14, glass: true }); m.depthWrite = false; return m; });
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + i * Math.PI / 4, at = (r, z) => new THREE.Vector3(Math.sin(a) * r, -Math.cos(a) * r, z);
      mesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([at(23.3, 1.4), at(27.1, 4), at(27.1, 27), at(24.2, 33), at(18.2, 37.6)], false, 'catmullrom', .05), 40, .45, 4), edge, 6);
    }
    mesh(g, lathe([[0, 40], [17, 40], [18.4, 41.4], [16, 43], [13.4, 43.4], [13, 49], [15.4, 50], [15, 52.4], [12, 52.6], [11.6, 50], [0, 50]], 40), brass);
    mesh(g, new THREE.CircleGeometry(11.4, 32).translate(0, 0, 50.2), flat('ink', '6,5,12', { k: .4, lo: .4, gloss: 1.2, rough: .03 }));
    const cap = new THREE.Group();
    mesh(cap, lathe([[0, 5], [9, 4.4], [14, 2.6], [15.6, 0], [13.6, 0], [0, .6]], 40).translate(0, -15.6, 0), brass);
    mesh(cap, new THREE.SphereGeometry(3, 16, 12).translate(0, -15.6, 7), brass);
    cap.position.set(0, 14.6, 52); cap.rotation.x = -2.8; g.add(cap);
    // (its hinge, at the back of the collar)
    mesh(g, new THREE.CylinderGeometry(2.4, 2.4, 11, 16).rotateZ(Math.PI / 2).translate(0, 15, 51.6), brass);
    mesh(g, new THREE.BoxGeometry(5, 4.4, 3).translate(0, 13.4, 50.2), brass);
    // a goose quill standing in it, leaning back and away
    const quill = new THREE.Group();
    const shaft = new THREE.CatmullRomCurve3([[0, 0, 0], [3, 1, 55], [9, 3, 115], [19, 6, 168], [31, 9, 205]].map((p) => new THREE.Vector3(...p)));
    mesh(quill, new THREE.TubeGeometry(shaft, 60, 1.25, 8), flat('quillShaft', '214,202,174', { k: .5, lo: .45, gloss: .8, rough: .3 }));
    const [c, x] = canvas(48, 190, 3), r = rng(58);
    for (let i = 0; i < 150; i++) {
      const t = i / 150, y = 186 - t * 180, w = 21 * Math.sin(Math.PI * Math.min(1, t * .86 + .06)) * (t > .9 ? 1 - (t - .9) * 6 : 1);
      for (const s of [-1, 1]) {
        const ww = w * (s < 0 ? .62 : 1) * (r() < .04 ? .6 : 1);
        const v = r(); x.strokeStyle = `rgba(${Math.round(210 + v * 28)},${Math.round(201 + v * 28)},${Math.round(182 + v * 27)},${.82 + r() * .18})`; x.lineWidth = .8 + r() * .6;
        x.beginPath(); x.moveTo(24, y); x.quadraticCurveTo(24 + s * ww * .55, y - 4, 24 + s * ww, y - 13 - r() * 4); x.stroke();
      }
    }
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(110,90,66,${r() * .3})`; x.fillRect(r() * 48, r() * 190, 1 + r() * 5, .5); }
    const vane = new THREE.PlaneGeometry(1, 1, 8, 40), p = vane.attributes.position, uv = vane.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + .5, t = p.getY(i) + .5, q = shaft.getPoint(.24 + .76 * t), half = (u - .5) * 46;
      p.setXYZ(i, q.x + half * .93, q.y + half * .22 + Math.abs(half) * .12, q.z - Math.abs(half) * .18);
      uv.setXY(i, u, 1 - t);
    }
    vane.computeVertexNormals();
    const feather = mesh(quill, vane, mat(T(c), { k: .35, lo: .55, side: THREE.DoubleSide }), 5);
    // (what of it casts a shadow: the barbs' outline, not the card they are drawn on)
    const cut_ = vane.clone(), fp = cut_.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const u = vane.attributes.uv.getX(i), t = 1 - vane.attributes.uv.getY(i), w = Math.sin(Math.PI * Math.min(1, t * .86 + .06)) * (t > .9 ? 1 - (t - .9) * 6 : 1);
      const q = shaft.getPoint(.24 + .76 * t), half = (u - .5) * 46 * w * (u < .5 ? .5 : .8);
      fp.setXYZ(i, q.x + half * .93, q.y + half * .22 + Math.abs(half) * .12, q.z - Math.abs(half) * .18);
    }
    feather.userData.shadowGeo = cut_;
    quill.position.set(0, 0, 38); quill.rotation.set(-.12, -.3, 0); g.add(quill);
    return g;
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

  // -------------------------------------------------------------- tea: a bone-china cup, banded cobalt
  // and gilt, in its saucer, a silver spoon laid in it (chamber.js: its steam)
  function teacup() {
    const g = new THREE.Group();
    const china = (key, rows, paint) => once('china|' + key, () => {
      const [c, x] = canvas(512, rows, 1), r = rng(1840 + rows);
      x.fillStyle = 'rgb(231,227,216)'; x.fillRect(0, 0, 512, rows);
      paint(x, r, (j, n) => j / (n - 1) * rows);        // (row of a profile's point j of n: v down)
      grain(x, 512, rows, 4);
      return mat(T(c, { repeat: true }), { k: .42, lo: .52, gloss: 1, rough: .07, f0: .045 });
    });
    const band = (x, y0, y1, fill) => { x.fillStyle = fill; x.fillRect(0, y0, 512, y1 - y0); };
    const gilt = 'rgb(190,148,72)', blue = 'rgb(34,52,112)';
    const saucer = [[0, 2.5], [34, 2.5], [37, 1], [41, .5], [43, 3], [56, 6], [70, 11], [76, 13.4], [75, 15], [72, 14], [60, 9], [46, 5.6], [40, 4.6], [30, 5.4], [0, 5.4]];
    mesh(g, lathe(saucer, 64), china('saucer', 280, (x, r, at) => {
      band(x, at(6.7, 15), at(9.1, 15), gilt); band(x, at(9.5, 15), at(10.5, 15), blue); band(x, at(10.55, 15), at(10.75, 15), gilt); band(x, at(11.9, 15), at(12.15, 15), gilt);
      for (let i = 0; i < 46; i++) { x.fillStyle = 'rgba(224,196,120,.9)'; x.beginPath(); x.arc(i * 512 / 46 + 5, at(10, 15), 1.9, 0, 7); x.fill(); }
    }));
    const cup = [[0, 4.5], [20, 4.5], [21, 5.5], [22.5, 8], [21.5, 10], [28, 13], [35, 21], [41, 34], [44, 48], [45.5, 62], [46.6, 66], [45.6, 67], [44, 66], [43, 60], [39.5, 44], [35, 30], [27, 20], [16, 15], [0, 14]];
    mesh(g, lathe(cup, 64).translate(0, 0, 4.5), china('cup', 360, (x, r, at) => {
      band(x, at(7.65, 19), at(8.55, 19), blue); band(x, at(7.45, 19), at(7.6, 19), gilt); band(x, at(8.6, 19), at(8.75, 19), gilt); band(x, at(9.45, 19), at(11.4, 19), gilt);
      for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(224,196,120,.95)'; x.beginPath(); x.arc(i * 12.8 + 4, at(8.1, 19), 2.2, 0, 7); x.fill(); }
      band(x, at(2.6, 19), at(2.9, 19), gilt);
      // (a sprig of forget-me-nots, five times round)
      for (let k = 0; k < 5; k++) {
        const cx = (k + .5) * 102.4, cy = at(6.35, 19);
        x.strokeStyle = 'rgba(66,104,70,.9)'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(cx - 20, cy + 10); x.quadraticCurveTo(cx, cy - 4, cx + 22, cy - 8); x.stroke();
        for (let i = 0; i < 9; i++) { x.fillStyle = 'rgba(74,112,76,.85)'; x.beginPath(); x.ellipse(cx - 18 + r() * 40, cy - 8 + r() * 18, 4.4, 1.7, r() * 3, 0, 7); x.fill(); }
        for (const [dx, dy] of [[-8, -2], [6, -9], [17, -3], [2, 5]]) { x.fillStyle = 'rgb(92,124,196)'; for (let q = 0; q < 5; q++) { const a = q / 5 * Math.PI * 2; x.beginPath(); x.arc(cx + dx + Math.cos(a) * 2.7, cy + dy + Math.sin(a) * 2.2, 1.9, 0, 7); x.fill(); } x.fillStyle = 'rgb(232,198,92)'; x.beginPath(); x.arc(cx + dx, cy + dy, 1.3, 0, 7); x.fill(); }
      }
    }));
    const plain = china('plain', 16, () => {}), gold_ = flat('chinaGilt', '188,148,74', { k: .45, lo: .4, gloss: 1, rough: .18, metal: 1 });
    const handle = new THREE.CatmullRomCurve3([[44, 0, 60], [59, 0, 64.5], [67.5, 0, 52], [60.5, 0, 36], [38, 0, 27]].map((p) => new THREE.Vector3(...p)));
    mesh(g, new THREE.TubeGeometry(handle, 40, 3.5, 12), plain);
    mesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(handle.getPoints(20).map((p, i) => { const t = handle.getTangent(i / 20); return p.clone().add(new THREE.Vector3(t.z, 0, -t.x).normalize().multiplyScalar(3.5)); })), 40, .7, 6), gold_);
    mesh(g, new THREE.CircleGeometry(42.7, 56).translate(0, 0, 62.5), flat('tea', '104,42,10', { k: .35, lo: .5, gloss: 1.4, rough: .03, f0: .04 }));
    mesh(g, new THREE.TorusGeometry(42.2, .9, 6, 64).translate(0, 0, 62.9), flat('teaEdge', '150,72,22', { k: .35, lo: .55, gloss: .8, rough: .1 }));   // (the meniscus, amber at the wall)
    // (the spoon laid in the saucer before it)
    const silver = flat('silver', '178,176,170', { k: .5, lo: .35, gloss: 1, rough: .16, metal: 1 });
    const stem = new THREE.CatmullRomCurve3([[-16, -55, 10.5], [10, -59, 10], [34, -57, 12.4], [60, -48, 16.8]].map((p) => new THREE.Vector3(...p)));
    mesh(g, new THREE.TubeGeometry(stem, 30, 1.5, 8), silver);
    mesh(g, new THREE.SphereGeometry(1, 28, 14).scale(13, 8.5, 2.6).rotateZ(-.15).translate(-27, -53.6, 10.2), silver);
    mesh(g, new THREE.SphereGeometry(1, 16, 10).scale(6.5, 3.8, 1.3).rotateZ(.34).translate(63, -46.8, 17), silver);
    return g;
  }

  return { letter, compass, dividers, inkwell, lens, teacup, shadows };
}
