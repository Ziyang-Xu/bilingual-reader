// The gramophone in the corner by the window (留声机), that reads the open book aloud (phonograph.js): pressed, it plays; pressed again, it is held.
//
// A real one: oak, carved, with a wooden horn; the District Museum of Nowy Sącz (then in Austrian Galicia), MNS/H/4422, scanned by Wirtualne Muzea
// Małopolski (CC0, tools/study_assets/build_gramophone.py). It stands on a small cabinet (Poly Haven, CC0), its horn towards who sits at the desk.
// The record on it is ours, and its label says which book it reads.
import * as THREE from './vendor/three.module.js';
import { loadPbrTex, makePbrMat } from './pbr_mat.js?v=1798107616';

const AT = (ROOM) => [890, ROOM.wall - 300, ROOM.floor], SMALL = .8, HIGH = 700 * SMALL, YAW = -.9;       // (the cabinet: where, how large, how high; which way the horn looks)
const PLATE = [-.0005, .1745, .004], RECORD = .0875, LABEL = .034;                // (m, in the gramophone's own frame, Y up: the plate's middle, the record's and its label's radius: seven inches)
const TURN = 78 / 60 * 2 * Math.PI;                                              // (a second)
// its horn, as balls along it (m; from the elbow to the mouth), and its case: what a press on it meets
const HORN = [[-.004, .335, -.215, .05], [-.006, .36, -.13, .065], [-.009, .385, -.03, .09], [-.012, .41, .08, .115], [-.015, .435, .19, .14], [-.018, .45, .3, .16]];
const CASE = [[-.14, 0, -.14], [.14, .2, .14]], ARM = [[-.03, .1, -.335], [.03, .34, -.13]];

// the title as it goes on the label: without what follows a colon or a bracket, on three lines at most
export function labelLines(title, wide = 15) {
  const t = String(title || '').replace(/\s*[(（[【].*$/, '').split(/\s*[:：—–]\s+|：/)[0].trim(), han = /[\u3400-\u9fff]/.test(t), room = han ? Math.ceil(wide * .55) : wide;
  const words = han ? [...t] : t.split(/\s+/), lines = [''];
  for (const w of words) {
    const at = lines.length - 1, next = lines[at] ? lines[at] + (han ? '' : ' ') + w : w;
    if (next.length <= room || !lines[at]) lines[at] = next; else if (lines.length < 3) lines.push(w); else { lines[at] = `${lines[at].slice(0, room - 1)}…`; break; }
  }
  return lines;
}

// kit: furnish.js's { LU, own, toW, ROOM, piece, pbr, contact, shade, redraw, grp }
export function makeGramophone({ LU, own, toW, ROOM, piece, pbr, contact, shade, redraw, grp }) {
  const [X, Y, Z] = AT(ROOM), place = [X, Y - 30, Z + HIGH];
  // (its own frame, metres with Y up -> the world)
  const M = toW.clone().multiply(new THREE.Matrix4().makeTranslation(...place)).multiply(new THREE.Matrix4().makeRotationZ(YAW))
    .multiply(new THREE.Matrix4().makeScale(1000, 1000, 1000)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  const back = M.clone().invert(), size = 1000 * Math.cbrt(Math.abs(toW.determinant()));
  let record = null, face = null, said = '', angle = 0, last = 0, speed = 0, standing = null;

  // the record: shellac, its grooves round a paper label
  const W = 1024;
  function paint() {
    const x = face.image.getContext('2d'), c = W / 2, r0 = LABEL / RECORD * c, book = typeof S !== 'undefined' ? S.book : null, title = book?.title || '';
    said = title;
    x.fillStyle = '#17120f'; x.fillRect(0, 0, W, W);
    // (bands of grooves, a little apart from each other, and the plain rim; the light runs in them, their own shade hardly differs)
    for (let r = r0 + 22; r < c - 12; r += 2.2) { const band = Math.sin(r * .071) + Math.sin(r * .173 + 1); x.strokeStyle = `rgba(${band > 1.35 ? '6,4,4' : '66,54,46'},${.16 + .1 * Math.abs(band)})`; x.lineWidth = 1; x.beginPath(); x.arc(c, c, r, 0, 7); x.stroke(); }
    const g = x.createRadialGradient(c, c, 0, c, c, r0); g.addColorStop(0, '#6d1f1a'); g.addColorStop(1, '#5a1814');
    x.fillStyle = g; x.beginPath(); x.arc(c, c, r0, 0, 7); x.fill();
    x.strokeStyle = '#c69a4e'; x.lineWidth = 2.4; for (const q of [.95, .9]) { x.beginPath(); x.arc(c, c, r0 * q, 0, 7); x.stroke(); }
    x.fillStyle = '#d9b36a'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const lines = labelLines(title), px = Math.min(44, 1.62 * r0 / Math.max(...lines.map((l) => l.length * (/[\u3400-\u9fff]/.test(l) ? 1 : .52)), 5));
    x.font = `600 ${px}px Baskerville, "Songti SC", serif`;
    lines.forEach((l, i) => x.fillText(l, c, c - r0 * .46 + (i - (lines.length - 1) / 2) * px * 1.12));
    x.font = 'italic 25px Baskerville, "Songti SC", serif'; x.fillText('vorgelesen', c, c + r0 * .42);
    x.font = '22px Baskerville, serif'; x.fillText('78', c, c + r0 * .7);
    x.fillStyle = '#0b0908'; x.beginPath(); x.arc(c, c, 9, 0, 7); x.fill();
    face.needsUpdate = true;
  }
  function cut() {
    const N = 72, pos = [], nor = [], uv = [], idx = [], ring = (r, h, ny, nr) => { const b = pos.length / 3; for (let i = 0; i <= N; i++) { const a = i / N * 2 * Math.PI, u = Math.cos(a), v = Math.sin(a); pos.push(u * r, h, v * r); nor.push(u * nr, ny, v * nr); uv.push(0, 0); } return b; };
    const rows = [[.0001, .0021, 1, 0], [LABEL, .0021, 1, 0], [RECORD - .0015, .0019, 1, 0], [RECORD - .0004, .0015, .7, .7], [RECORD, .001, 0, 1], [RECORD - .0004, .0002, -.7, .7]].map((q) => ring(...q));
    for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < N; i++) idx.push(rows[k] + i, rows[k] + i + 1, rows[k + 1] + i, rows[k + 1] + i, rows[k] + i + 1, rows[k + 1] + i + 1);
    const g = own(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const c = Object.assign(document.createElement('canvas'), { width: W, height: W });
    face = own(new THREE.CanvasTexture(c)); face.colorSpace = THREE.NoColorSpace; face.anisotropy = 8;
    paint();
    record = new THREE.Mesh(g, own(makePbrMat(LU, face, { rough: .3, metal: 0, solid: true })));
    record.name = 'record'; record.matrixAutoUpdate = false; record.renderOrder = -11.5; record.matrix.copy(M).multiply(new THREE.Matrix4().makeTranslation(...PLATE)); record.matrixWorldNeedsUpdate = true;
    turned(); grp.add(record);
  }
  // (the record itself stands still and its picture goes round on it: a thing whose place changes keeps the study's picture from coming to rest, post.js)
  function turned() {
    const g = record.geometry, P = g.attributes.position, U = g.attributes.uv, c = Math.cos(angle), s = Math.sin(angle), k = .5 / RECORD;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); U.setXY(i, .5 + (x * c + z * s) * k, .5 - (z * c - x * s) * k); }
    U.needsUpdate = true;
  }
  // at each picture of the study: as far on as it has turned since the last (now: s)
  function tick(now = performance.now() / 1000) {
    if (!record) return false;
    const want = window.Phonograph?.state().speed || 0, dt = Math.min(.25, Math.max(0, now - last)); last = now;
    speed += Math.sign(want - speed) * Math.min(Math.abs(want - speed), dt / .34);
    if (speed > 0) { angle = (angle + TURN * speed * dt) % (2 * Math.PI); turned(); }
    return speed > 0 || want > 0;
  }
  const stand = () => (standing ||= made());
  function made() {
    const part = (n, o = {}) => { const at = (q) => loadPbrTex(`assets/models/textures/gramophone_${n}_${q}.jpg`, { repeat: true, onLoad: redraw }); return own(makePbrMat(LU, at('diff'), { armMap: at('arm'), metal: 1, rough: 1, ...o })); };
    shade(X - 260, Y - 210, X + 260, Y + 210);
    return Promise.all([piece('ClassicNightstand_01', [X, Y, Z], 0, [pbr('ClassicNightstand_01', { tint: [1.2, 1, .9] })], SMALL),
      // (its oak darkened by a hundred years, as the museum's lights do not show it)
      piece('gramophone', place, YAW, [part('case', { metal: .1, tint: [.78, .7, .62] }), part('plate', { rough: .5 }), part('horn', { metal: 0, tint: [.9, .86, .8] }), part('plate')], 1)
        .then((got) => { const dark = contact([{ geo: got[0].geometry }], .2, .02); dark.matrix.copy(toW).multiply(new THREE.Matrix4().makeTranslation(place[0], place[1], place[2] + .8)).multiply(new THREE.Matrix4().makeRotationZ(YAW)); grp.add(dark); cut(); })])
      .then(() => { grp.updateMatrixWorld(true); redraw(); });
  }
  if (typeof document !== 'undefined') document.addEventListener('phonograph', () => { if (face && typeof S !== 'undefined' && S.book && S.book.title !== said) { paint(); redraw(); } });

  // how far off a sight meets it, or Infinity
  const _r = new THREE.Ray(), _b = new THREE.Box3(), _s = new THREE.Sphere(), _p = new THREE.Vector3();
  function hit(ray) {
    if (!record) return Infinity;
    _r.copy(ray).applyMatrix4(back); _r.direction.normalize();
    let best = Infinity;
    const met = (q) => { if (q) best = Math.min(best, q.distanceTo(_r.origin)); };
    for (const [a, b] of [CASE, ARM]) met(_r.intersectBox(_b.set(new THREE.Vector3(...a), new THREE.Vector3(...b)), _p));
    for (const [x, y, z, r] of HORN) met(_r.intersectSphere(_s.set(new THREE.Vector3(x, y, z), r), _p));
    return best * size;
  }
  const tip = () => {
    const s = window.Phonograph?.state();
    return s?.state === 'on' ? '留声机（点一下，停一停）' : s?.state === 'held' ? '留声机（点一下，接着读）' : '留声机（点一下，把翻开的这一页读给你听）';
  };
  return { stand, tick, hit, tip, angle: () => angle, label: () => said };
}
