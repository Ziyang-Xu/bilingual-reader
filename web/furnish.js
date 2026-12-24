// What stands about the study away from the desk, seen when one steps back to look at the whole room: a
// longcase clock going by the right time, an armchair, a marble bust on its stand, and the chandelier
// under the ceiling's rose. Scanned or modelled pieces from Poly Haven (CC0, tools/study_assets/
// build_furniture.py; kept out of git): without them the room is only emptier. None of it is in sight
// from the desk, so it is got when the room is at rest, or when one first steps back.
import * as THREE from './vendor/three.module.js';
import { loadGLB } from './glb.js?v=1798115315';
import { loadPbrTex, makePbrMat, cutGlass } from './pbr_mat.js?v=1798115315';
import { makeGlobe } from './globe.js?v=1798115315';
import { makeGramophone } from './gramophone.js?v=1798115315';

// the chandelier: how it hangs, and its eighteen bulbs, as they stand in the model (m, its Y up); each gives
// BULB of a wall candle's light (tools/bake lights the room by them)
const HANG = { drop: 22, yaw: .2, k: .66 };
const BULBS = [[.337, -.081], [-.334, .096], [-.332, -.096], [.249, -.238], [-.249, -.239], [.083, -.335], [-.082, -.334], [.329, .112], [.241, .252],
  [.071, .342], [-.242, .251], [-.072, .342]].map(([x, z]) => [x, -.708, z]).concat(
  [[.107, .204], [-.114, -.195], [.113, -.195], [.228, .011], [-.228, .001], [-.107, .204]].map(([x, z]) => [x, -.631, z]));
export const BULB = .09;
export const bulbsMm = (ROOM, ROSE) => BULBS.map(([x, y, z]) => {
  const k = 1000 * HANG.k, a = x * k, b = -z * k, c = Math.cos(HANG.yaw), s = Math.sin(HANG.yaw);
  return [ROSE[0] + a * c - b * s, ROSE[1] + a * s + b * c, ROOM.ceil - HANG.drop + y * k];
});
// a lit bulb: its glass full of light, whitest where one looks deepest into it; and the bloom about it in the eye
const GLOW_VS = 'varying vec3 vN, vE; void main() { vec4 e = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vE = -e.xyz; gl_Position = projectionMatrix * e; }';
const GLOW_FS = 'uniform float k; varying vec3 vN, vE; void main() { float f = abs(dot(normalize(vN), normalize(vE))); gl_FragColor = vec4(mix(vec3(1.0, 0.62, 0.26), vec3(1.15, 1.0, 0.76), smoothstep(0.15, 0.85, f)) * k, k * 0.9); }';
const HALO_VS = 'attribute vec2 off; varying vec2 vO; void main() { vO = off; vec4 e = modelViewMatrix * vec4(position, 1.0); e.xy += off * SIZE * length(modelMatrix[0].xyz); gl_Position = projectionMatrix * e; }'.replace('SIZE', '95.0');
const HALO_FS = 'uniform float k; varying vec2 vO; void main() { float r = length(vO); float a = 0.34 * exp(-r * r * 26.0) + 0.10 * exp(-r * r * 7.0); gl_FragColor = vec4(vec3(1.0, 0.70, 0.36) * a * k * (1.0 - smoothstep(0.7, 1.0, r)), 0.0); }';

// (a slender table by the window, left of it, and the globe on it: 761 mm high at size 1)
const STAND = { at: (ROOM) => [-1180, ROOM.wall - 330, ROOM.floor], k: 1.02, yaw: .56 };
const UP = new THREE.Matrix4().makeRotationX(Math.PI / 2);       // (glTF's Y up -> the room's Z up)

// kit: { LU, own, W: toW (mm -> world), ROOM, ROSE, shade(x0, y0, x1, y1): a soft shadow laid on the floor }
export function furnish({ LU, own, toW, ROOM, ROSE, shade }) {
  const grp = new THREE.Group();
  let started = null, hands = null, shown = -1, light = null, lightK = 1, burnK = 0, lit = [];
  const redraw = () => document.dispatchEvent(new Event('parrotchange'));
  const pbr = (name, o = {}) => {
    const at = (k, x) => loadPbrTex(`assets/models/textures/${name}_${k}.jpg`, { repeat: true, onLoad: redraw, ...x });
    return own(makePbrMat(LU, at('diff'), { norMap: at('nor', { normal: true }), norGL: true, ...(o.roughMap ? { roughMap: at('rough') } : { armMap: at('arm') }), metal: 1, rough: 1, ...o, roughMap: o.roughMap ? at('rough') : undefined }));
  };
  const glass = () => own(makePbrMat(LU, (() => { const c = document.createElement('canvas'); c.width = c.height = 4; const x = c.getContext('2d'); x.fillStyle = 'rgba(180,196,192,.06)'; x.fillRect(0, 0, 4, 4); const t = new THREE.CanvasTexture(c); return t; })(), { rough: .05, glass: true, opacity: .16 }));
  // a piece set down at (x, y, z) mm, turned by yaw (0: its front toward the desk's reader, -Y), k its size
  async function piece(name, [x, y, z], yaw, mats, k = 1) {
    const { parts } = await loadGLB(`assets/models/${name}.glb`);
    const M = toW.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeRotationZ(yaw))
      .multiply(new THREE.Matrix4().makeScale(1000 * k, 1000 * k, 1000 * k)).multiply(UP);
    return parts.map(({ name: n, geo }, i) => {
      const o = new THREE.Mesh(geo, mats[Math.min(i, mats.length - 1)]);
      o.name = n; o.matrixAutoUpdate = false; o.matrix.copy(M); o.matrixWorldNeedsUpdate = true;
      if (o.material.transparent) o.renderOrder = 5; else o.renderOrder = -12;
      grp.add(o); if (z < ROOM.floor + 750 && z >= ROOM.floor) { standing.push(o); o.visible = lightK > .01; }
      return o;
    });
  }
  function tick(now = new Date()) {
    if (!hands) return;
    const m = now.getHours() * 60 + now.getMinutes();
    if (m === shown) return;
    shown = m;
    // (the hands as they were modelled point to 312.7 and 222.7 degrees; turned about their arbor)
    for (const [o, at, rest] of [[hands[0], m / 2, 312.7], [hands[1], m * 6, 222.7]]) {
      const a = -(at - rest) * Math.PI / 180, [px, py, pz] = [0, 1.7319, .1255];
      o.matrix.copy(hands.M).multiply(new THREE.Matrix4().makeTranslation(px, py, pz)).multiply(new THREE.Matrix4().makeRotationZ(a)).multiply(new THREE.Matrix4().makeTranslation(-px, -py, -pz));
      o.matrixWorldNeedsUpdate = true;
    }
  }
  const standing = [];
  // (on: once anyone is up in the study. Nothing here thins away before one's eyes: what stands or hangs about the room stays, and
  // goes out of the picture as one walks past it. The clock alone stands where one stands to look at the middle case: aside, it is
  // put away while it is out of sight, shelf.js)
  let clock = [], away = false;
  function hang(on) {
    lightK = on ? 1 : 0;
    for (const m of lit) { m.material.uniforms.k.value = burnK * lightK; m.visible = burnK * lightK > .01; }
    if (light) light[1].material.uniforms.k.value = burnK;
    for (const o of [...(light || []), ...standing]) o.visible = lightK > 0 && !(away && clock.includes(o));
  }
  function aside(on) { if (away !== on) { away = on; for (const o of clock) o.visible = lightK > 0 && !on; } }
  // Clear glass drawn, how far off it is put down after it (order: after whatever is seen through it): the frames are laid over one another by
  // that (post.js), and by the ceiling's behind it each dish left a trail on the plaster as one walked
  function depthOf(o, order) {
    const d = new THREE.Mesh(o.geometry, own(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })));
    d.matrixAutoUpdate = false; d.matrix.copy(o.matrix); d.matrixWorldNeedsUpdate = true; d.renderOrder = order; grp.add(d); return d;
  }
  // the crystal dish under each candle, about its bulb's axis: every point's place from that (cutGlass). Drawn as plain thin glass they
  // could not be seen but for a hair of a line here and there, where one looked along their rims
  function dishes(o) {
    const P = o.geometry.attributes.position, at = new Float32Array(P.count * 3), foot = BULBS.map(() => [9, -9]), of = [];
    for (let i = 0; i < P.count; i++) {
      let best = 0, d = 9;
      BULBS.forEach(([x, y, z], j) => { const q = Math.hypot(P.getX(i) - x, P.getZ(i) - z) + (Math.abs(P.getY(i) - y) > .15 ? 1 : 0); if (q < d) { d = q; best = j; } });
      of.push(best); const f = foot[best]; f[0] = Math.min(f[0], P.getY(i)); f[1] = Math.max(f[1], P.getY(i));
    }
    for (let i = 0; i < P.count; i++) { const [x, , z] = BULBS[of[i]], [a, b] = foot[of[i]]; at.set([P.getX(i) - x, P.getZ(i) - z, (P.getY(i) - a) / Math.max(b - a, 1e-4)], i * 3); }
    o.geometry.setAttribute('cup', new THREE.BufferAttribute(at, 3));
  }
  // (the bulbs alight, k: from dusk; their light on the room is the bake's, with the wall candles')
  function burn(k) { if (Math.abs(k - burnK) > .004) { burnK = k; hang(lightK); } }
  function bulbs() {
    const add = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    const lamp = (geo) => {
      const m = new THREE.Mesh(geo, own(new THREE.ShaderMaterial({ uniforms: { k: { value: 0 } }, vertexShader: GLOW_VS, fragmentShader: GLOW_FS, ...add, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })));
      m.matrixAutoUpdate = false; m.matrix.copy(light[0].matrix); m.renderOrder = 6; return m;
    };
    // (the bulbs are of one mesh with the brass: their triangles picked out of it, 30 mm under each one's middle and up)
    const src = light[0].geometry, P = src.attributes.position, pick = [], ix = src.index, at = (i) => (ix ? ix.getX(i) : i);
    const inBulb = (v) => BULBS.some(([x, y, z]) => P.getY(v) > y - .0305 && Math.hypot(P.getX(v) - x, P.getZ(v) - z) < .02);
    for (let i = 0; i < (ix ? ix.count : P.count); i += 3) if (inBulb(at(i)) && inBulb(at(i + 1)) && inBulb(at(i + 2))) pick.push(at(i), at(i + 1), at(i + 2));
    const bulb = own(new THREE.BufferGeometry());
    for (const n of ['position', 'normal']) bulb.setAttribute(n, src.attributes[n]);
    bulb.setIndex(pick);
    const glow = lamp(bulb);
    const pos = [], off = [], idx = [];
    for (const p of bulbsMm(ROOM, ROSE)) { const n = pos.length / 3; for (const o of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(...p); off.push(...o); } idx.push(n, n + 1, n + 2, n, n + 2, n + 3); }
    const g = own(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('off', new THREE.Float32BufferAttribute(off, 2)); g.setIndex(idx);
    const halo = new THREE.Mesh(g, own(new THREE.ShaderMaterial({ uniforms: { k: { value: 0 } }, vertexShader: HALO_VS, fragmentShader: HALO_FS, ...add })));
    halo.matrixAutoUpdate = false; halo.matrix.copy(toW); halo.renderOrder = 7; halo.frustumCulled = false;
    lit = [glow, halo]; grp.add(...lit);
  }
  const load = () => (started ||= (async () => {
    const L = ROOM.left, F = ROOM.floor, EAST = Math.PI / 2;
    // (moved anything here: tools/dev/furniture_gap.py measures that no two pieces, nor a picture's frame, meet)
    const set = [
      // (the clock against the left wall, between the picture and the bust: seen from the back of the room it hides neither)
      (async () => {
        const wood = pbr('vintage_grandfather_clock_01', { tint: [.74, .68, .62], aoStr: .9 });
        const got = await piece('vintage_grandfather_clock_01', [L + 205, -1080, F], EAST, [wood, glass(), wood, wood], .96);
        clock = got; hands = got.slice(-2); hands.M = hands[0].matrix.clone(); tick();
        shade(L + 10, -1440, L + 520, -720);
      })(),
      (async () => { await piece('ArmChair_01', [-480, -1340, F + 6], EAST - .3, [pbr('ArmChair_01', { sheen: .25 })], 1); shade(-980, -1840, 20, -840); })(),
      (async () => {
        await piece('ClassicConsole_01', [L + 252, -1920, F], EAST, [pbr('ClassicConsole_01')], .7);
        await piece('marble_bust_01', [L + 232, -2040, F + 690], EAST + .25, [pbr('marble_bust_01', { roughMap: true, metal: 0, tint: [.86, .82, .74] })], .92);
        // (beside it a white porcelain horse in the levade: the Augarten manufactory's subject, from Vienna's riding school)
        await piece('horse_statue_01', [L + 250, -1716, F + 690], EAST - .5, [pbr('horse_statue_01', { tint: [.95, .93, .89] })], .95);
        shade(L + 6, -2500, L + 520, -1340);
      })(),
      (async () => { const b = pbr('Chandelier_03', { tint: [1.35, 1.08, .66], metal: 1.3 }); light = await piece('Chandelier_03', [ROSE[0], ROSE[1], ROOM.ceil - HANG.drop], HANG.yaw, [b, own(cutGlass(LU))], HANG.k); dishes(light[1]); bulbs(); light.push(depthOf(light[1], 8)); })(),
    ];
    const all = await Promise.allSettled([...set, gramophone.stand()]); hang(lightK);
    for (const r of all) if (r.status === 'rejected') console.warn('furnish', r.reason);
    grp.updateMatrixWorld(true); redraw();
  })());
  // (by the window, on its table: the globe, turned to who sits at the desk. In sight from there, so not with the rest)
  const [gx, gy, gz] = STAND.at(ROOM), globe = makeGlobe({ LU, own, toW, piece, contact, redraw, grp }, [gx, gy, gz + 761 * STAND.k], STAND.yaw);
  const sill = () => { shade(gx - 240, gy - 240, gx + 240, gy + 240);
    return Promise.all([piece('side_table_tall_01', [gx, gy, gz], .3, [pbr('side_table_tall_01', { tint: [.95, .85, .78] })], STAND.k), globe.stand()])
    .then(() => { grp.updateMatrixWorld(true); redraw(); }).catch((e) => console.warn('furnish', e)); };
  // (the small round table on the balcony; out: the material of what stands out of doors, chamber.js)
  const terrace = (to, out) => loadGLB('assets/models/round_wooden_table_01.glb').then(({ parts }) => {
    const at = [1090, ROOM.wall + ROOM.deep + 720, ROOM.floor - 20], k = 540;
    const m = out(loadPbrTex('assets/models/textures/round_wooden_table_01_diff.jpg', { repeat: true, onLoad: redraw }), { gloss: .5, tint: [1.25, 1.12, 1] });
    for (const { geo } of parts) {
      const o = new THREE.Mesh(geo, m); o.matrixAutoUpdate = false; o.renderOrder = -10;
      o.matrix.copy(toW).multiply(new THREE.Matrix4().makeTranslation(...at)).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(UP); to.add(o);
    }
    to.updateMatrixWorld(true); redraw();
  }).catch((e) => console.warn('furnish', e));
  // what a thing darkens of the table it lies on: its outline from above (parts: metres; low: only what of it is no higher than that), soft, the more so further out
  function contact(parts, half, low = Infinity) {
    const c = document.createElement('canvas'), n = c.width = c.height = 128, x = c.getContext('2d'), out_ = document.createElement('canvas'); out_.width = out_.height = n;
    x.fillStyle = '#000'; x.beginPath();
    for (const { geo } of parts) { const P = geo.attributes.position, ix = geo.index; for (let i = 0; i < ix.count; i += 3) {
      if (P.getY(ix.getX(i)) > low) continue;
      const [a, b, d] = [0, 1, 2].map((k) => { const j = ix.getX(i + k); return [(P.getX(j) / half * .5 + .5) * n, (P.getZ(j) / half * .5 + .5) * n]; });
      const [p, q] = (b[0] - a[0]) * (d[1] - a[1]) > (b[1] - a[1]) * (d[0] - a[0]) ? [b, d] : [d, b];   // (all turned one way, or they cancel out)
      x.moveTo(...a); x.lineTo(...p); x.lineTo(...q);
    } }
    x.fill('nonzero');
    const y = out_.getContext('2d');
    for (const [R, a] of [[2.5, .05], [6, .035], [13, .02]]) { y.globalAlpha = a; for (let i = 0; i < 24; i++) { const t = i * 2.4, q = R * Math.sqrt((i + .5) / 24); y.drawImage(c, Math.cos(t) * q, Math.sin(t) * q); } }
    const t = own(new THREE.CanvasTexture(out_)); t.colorSpace = THREE.NoColorSpace;
    const g = own(new THREE.PlaneGeometry(2 * half * 1000, 2 * half * 1000));
    const m = new THREE.Mesh(g, own(new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })));
    m.matrixAutoUpdate = false; m.renderOrder = -9.9; return m;
  }
  // A field glass lies on that table (book.js: taken up, the palace is looked at through it). It lies with its cups to the one who
  // sits there; k: how far it has been brought up to the eyes (1: before them, out of sight itself)
  const fieldGlass = { box: new THREE.Box3(), parts: [], raise() {} };
  const lens = (to, out) => loadGLB('assets/models/vintage_binocular.glb').then(({ parts }) => {
    const at = (k, x) => loadPbrTex(`assets/models/textures/vintage_binocular_${k}.jpg`, { repeat: true, onLoad: redraw, ...x });
    const m = out(at('diff'), { gloss: 1, nor: at('nor', { normal: true }), arm: at('arm') });
    const lies = new THREE.Vector3(1090 - 205, ROOM.wall + ROOM.deep + 720 - 150, ROOM.floor - 20 + 543 + 27.5), eyes = new THREE.Vector3(-120, ROOM.wall + ROOM.deep + 200 + 95, ROOM.floor + 1185);
    const q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI - 1.05)), q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI)), size = new THREE.Vector3(1000, 1000, 1000);
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const { geo } of parts) { const o = new THREE.Mesh(geo, m); o.matrixAutoUpdate = false; o.renderOrder = -10; to.add(o); fieldGlass.parts.push(o); }
    const dark = contact(parts, .16); dark.matrix.copy(toW).multiply(new THREE.Matrix4().compose(lies.clone().setZ(ROOM.floor - 20 + 543.6), q0, new THREE.Vector3(1, 1, 1))); to.add(dark);
    fieldGlass.raise = (k) => {
      dark.material.opacity = Math.max(0, 1 - k * 5); dark.visible = dark.material.opacity > 0;
      p.lerpVectors(lies, eyes, k); p.z += Math.sin(Math.PI * k) * 40; q.slerpQuaternions(q0, q1, Math.min(1, k * 1.25));
      for (const o of fieldGlass.parts) { o.matrix.copy(toW).multiply(new THREE.Matrix4().compose(p, q, size)).multiply(UP); o.visible = k < 1; o.matrixWorldNeedsUpdate = true; }
    };
    fieldGlass.raise(0); to.updateMatrixWorld(true);
    for (const o of fieldGlass.parts) fieldGlass.box.expandByObject(o);
    redraw();
  }).catch((e) => console.warn('furnish', e));
  const gramophone = makeGramophone({ LU, own, toW, ROOM, piece, pbr, contact, shade, redraw, grp });
  return { grp, load, sill, gramophone, globe, tick, hang, aside, clockAt: [[ROOM.left + 20, -1384, ROOM.floor], [ROOM.left + 440, -776, 1360]], burn, terrace, lens, fieldGlass };
}
