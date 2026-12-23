// The watch on the desk: an open-faced gold pocket watch after those A. Lange & Söhne made at Glashütte a hundred
// years ago — white enamel dial, black numerals, blued hands, small seconds over the 6, the winding crown and its bow
// at 12, and a length of its chain. The dial, hands and movement are a model (tools/study_assets/build_watch.py, drawn
// for a wristwatch, here brought to a pocket watch's size); the case, bow and chain are turned here. Its hands go by
// the clock, its balance swings (3 Hz, 21 600 an hour), and it turns over to show the movement under the glass back.
// Where it lies and how it is seen: deskwatch.js.
//
// Coordinates: mm, the case's middle at the origin, z up out of the dial, +y to 12 o'clock; it rests on z = REST.
import * as THREE from './vendor/three.module.js';
import { loadGLB } from './glb.js?v=1798064179';
import { makePbrMat } from './pbr_mat.js?v=1798064179';
import { watchShadows } from './watchshadow.js?v=1798064179';

const K = 19.25 / 31.5;                          // (build_watch.py: the head drawn big, then brought to a wrist's size)
const G = 1.22;                                  // (and from that to the pocket's: 47 mm across)
export const REST = -6;                          // the lowest point of the back
const FRONT = 5.8;                               // the bezel over the dial
const BEAT_HZ = 6;
// what it takes of the desk, mm about the case's middle: x0 x1 y0 y1 (its chain laid out beyond the 12)
export const EXTENT = [-24.6, 24.6, -24, 108];

// the mechanism at the time `ms`: where the hands point (seconds in sixths), how the balance swings
export function escapementTime(now = Date.now()) {
  const d = new Date(now);
  const raw = d.getSeconds() + d.getMilliseconds() / 1000;
  const beat = Math.floor(raw * BEAT_HZ), f = raw * BEAT_HZ - beat;
  const micro = f < 0.24 ? (f / 0.24) * (2 - f / 0.24) : 1;
  const sec = (beat + micro * 0.06) / BEAT_HZ;
  const min = d.getMinutes() + raw / 60;
  const hr = (d.getHours() % 12) + min / 60;
  return { sec, min, hr, osc: Math.sin(raw * Math.PI * BEAT_HZ) };
}

// The dial, white enamel fired on copper, its figures and railway track painted in black; the hands are the model's
function paintStatic3DDial(ctx, size) {
  const cx = size / 2, cy = size / 2, dr = size * 0.495;
  ctx.save();
  ctx.clearRect(0, 0, size, size);
  const dialG = ctx.createRadialGradient(cx - dr * 0.22, cy - dr * 0.25, dr * 0.06, cx, cy, dr);
  dialG.addColorStop(0, '#fbf9f2');
  dialG.addColorStop(0.58, '#f7f4ea');
  dialG.addColorStop(0.92, '#efebdf');
  dialG.addColorStop(1, '#e2dccc');
  ctx.fillStyle = dialG;
  ctx.fillRect(0, 0, size, size);

  // (the middle let in a hair)
  const midR = dr * 0.56;
  ctx.strokeStyle = 'rgba(54,44,32,0.10)';
  ctx.lineWidth = Math.max(1.5, dr * 0.012);
  ctx.beginPath(); ctx.arc(cx, cy, midR, 0, Math.PI * 2); ctx.stroke();

  // Crisp bold Chemin-de-fer (railway-track) outer minute ring (legible even at grazing desk angle!)
  const rOut = dr * 0.942, rIn = dr * 0.865;
  ctx.strokeStyle = '#101217';
  ctx.lineWidth = Math.max(1.8, dr * 0.012);
  ctx.beginPath(); ctx.arc(cx, cy, rOut, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, rIn, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const five = i % 5 === 0;
    ctx.lineWidth = five ? Math.max(2.6, dr * 0.022) : Math.max(1.4, dr * 0.0095);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
    ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
    ctx.stroke();
    if (five) {
      ctx.fillStyle = '#0e1015';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * (rIn - dr * 0.028), cy + Math.sin(a) * (rIn - dr * 0.028), Math.max(2.0, dr * 0.017), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crisp Lange 1815 Arabic numerals (1..12, omitting 6 for the physical recessed small-seconds subdial)
  ctx.fillStyle = '#0d0f14';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${dr * 0.2}px "Didot", "Baskerville", "Times New Roman", Georgia, serif`;
  const numR = dr * 0.715;
  for (let h = 1; h <= 12; h++) {
    if (h === 6) continue;
    const a = (h / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(String(h), cx + Math.cos(a) * numR, cy + Math.sin(a) * numR + dr * 0.01);
  }
  ctx.font = `italic 700 ${dr * 0.092}px "Baskerville", Georgia, serif`;
  ctx.fillText('A. Lange & Söhne', cx, cy - dr * 0.34);
  ctx.font = `600 ${dr * 0.056}px "Baskerville", Georgia, serif`;
  ctx.fillStyle = '#26282e';
  ctx.fillText('Glashütte b/ Dresden', cx, cy - dr * 0.25);

  // Recessed 6-o'clock small-seconds subdial azurage rings & 60-sec scale
  const subCy = cy + dr * 0.445, subR = dr * 0.275;
  const subG = ctx.createRadialGradient(cx + subR * 0.16, subCy + subR * 0.20, subR * 0.08, cx, subCy, subR);
  subG.addColorStop(0, '#f6f3e9');
  subG.addColorStop(0.76, '#efebdf');
  subG.addColorStop(1, '#d8d2c0');
  ctx.fillStyle = subG;
  ctx.beginPath(); ctx.arc(cx, subCy, subR, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(58,48,36,0.14)';
  ctx.lineWidth = 1.2;
  for (let rr = subR * 0.20; rr < subR * 0.94; rr += subR * 0.095) {
    ctx.beginPath(); ctx.arc(cx, subCy, rr, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.strokeStyle = '#111318';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const maj = i % 10 === 0, mid = i % 5 === 0;
    const r0 = subR * (maj ? 0.74 : mid ? 0.81 : 0.86), r1 = subR * 0.94;
    ctx.lineWidth = maj ? 4 : mid ? 3 : 1.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, subCy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, subCy + Math.sin(a) * r1);
    ctx.stroke();
  }
  for (const [k, w] of [[0.95, 2.4], [0.85, 1.6]]) { ctx.lineWidth = w; ctx.beginPath(); ctx.arc(cx, subCy, subR * k, 0, Math.PI * 2); ctx.stroke(); }
  ctx.fillStyle = '#101217';
  ctx.font = `700 ${subR * 0.3}px "Baskerville", Georgia, serif`;
  for (const [val, deg] of [['60', -90], ['10', -30], ['20', 30], ['30', 90], ['40', 150], ['50', 210]]) {
    const a = deg * Math.PI / 180;
    ctx.fillText(val, cx + Math.cos(a) * subR * 0.56, subCy + Math.sin(a) * subR * 0.56 + subR * 0.02);
  }
  ctx.restore();
}

// Glashütte-ribbed untreated German silver (Neusilber) 3/4 plate texture for the 3D Calibre L051.1 caseback
function paintGermanSilverPlate(ctx, size) {
  ctx.save();
  // (a warm pale gold-grey: darker here than the metal looks, the room mirrored in it adds the rest)
  ctx.fillStyle = '#a8966f';
  ctx.fillRect(0, 0, size, size);
  const stripeW = size / 11;
  for (let i = -2; i < 14; i++) {
    const x0 = i * stripeW;
    const sg = ctx.createLinearGradient(x0, 0, x0 + stripeW, 0);
    sg.addColorStop(0.0, '#6f6047');
    sg.addColorStop(0.34, '#c2b086');
    sg.addColorStop(0.62, '#a8966f');
    sg.addColorStop(1.0, '#5e5039');
    ctx.fillStyle = sg;
    ctx.fillRect(x0, 0, stripeW, size);
    ctx.strokeStyle = 'rgba(62,52,38,0.20)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0, size); ctx.stroke();
  }
  // Fine circular brushed sheen + subtle movement signature engraving
  ctx.fillStyle = 'rgba(54,42,26,0.58)';
  ctx.font = `italic 600 ${size * 0.032}px "Baskerville", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('A. Lange & Söhne · Glashütte b/ Dresden', size * 0.44, size * 0.78);
  ctx.font = `500 ${size * 0.024}px "Baskerville", Georgia, serif`;
  ctx.fillText('Nº 61 815', size * 0.44, size * 0.83);
  ctx.restore();
}

// Paint tangent-space normal map for Glashütte-ribbed German silver 3/4 plate (real metallic stripe shimmer!)
function paintGlashutteNormal(size) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  const img = x.createImageData(size, size), d = img.data;
  const stripeW = size / 11;       // (the same ribs as the picture's)
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const f = (px % stripeW) / stripeW; // 0..1 across each Glashütte rib
      const nx = Math.cos(f * Math.PI) * 0.24;
      const ny = Math.sin(py * 0.65 + px * 0.12) * 0.05;
      const idx = (py * size + px) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = 238;
      d[idx + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}


// a wheel ground in sunrays: fine spokes of light and shade about its middle
function paintSunray(ctx, size) {
  const c = size / 2;
  ctx.fillStyle = '#6a655a'; ctx.fillRect(0, 0, size, size);      // (steel, dark here: the room mirrored lightens it)
  for (let i = 0; i < 360; i++) {
    const a = i / 360 * Math.PI * 2, k = Math.sin(i * 2.399) * 0.5 + Math.sin(i * 0.131) * 0.5;
    ctx.strokeStyle = k > 0 ? `rgba(206,198,180,${0.55 * k})` : `rgba(40,34,24,${-0.6 * k})`;
    ctx.lineWidth = size / 150;
    ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(c + Math.cos(a) * c * 1.5, c + Math.sin(a) * c * 1.5); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(86,74,56,0.35)'; ctx.lineWidth = size / 90;
  for (const k of [0.34, 0.82]) { ctx.beginPath(); ctx.arc(c, c, c * k, 0, Math.PI * 2); ctx.stroke(); }
}

// the balance bridge's engraving: scrolls and leaves cut into the gilt (a texture over the whole case's
// width, as the plate's, laid on through the same coordinates)
function paintScrolls(ctx, size) {
  ctx.fillStyle = '#e9c27c'; ctx.fillRect(0, 0, size, size);
  let q = 31;
  const r = () => ((q = (q * 48271) % 2147483647) / 2147483647);
  ctx.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const x = r() * size, y = r() * size, rad = size * (0.008 + r() * 0.018), a = r() * Math.PI * 2, dir = r() < 0.5 ? 1 : -1;
    for (const [off, col, w] of [[0, 'rgba(96,62,20,0.70)', 0.0030], [size * 0.0022, 'rgba(255,240,200,0.65)', 0.0018]]) {
      ctx.strokeStyle = col; ctx.lineWidth = size * w;
      ctx.beginPath();
      for (let t = 0; t <= 1.001; t += 0.08) {
        const th = a + dir * t * Math.PI * 1.7, rr = rad * (1 - 0.7 * t);
        const px = x + off + Math.cos(th) * rr, py = y + off + Math.sin(th) * rr;
        if (t === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
}

// The materials, one set for the page (both renderers use them).
let mats = null;
function materials(kit) {
  if (mats) return mats;
  const { T, canvas, LU } = kit;
  const pbr = (tex, o) => makePbrMat(LU, tex, o);
  const flat = (rgb, o, s = 8) => { const [c, x] = canvas(s, s, 1); x.fillStyle = rgb; x.fillRect(0, 0, s, s); return pbr(T(c), o); };
  const sized = (paint, size) => { const c = document.createElement('canvas'); c.width = c.height = size; paint(c.getContext('2d'), size); const t = T(c); t.anisotropy = 16; return t; };
  const [brush, bx] = canvas(128, 128, 1);
  bx.fillStyle = 'rgb(232, 182, 112)'; bx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) { bx.fillStyle = y % 4 === 0 ? 'rgba(255,232,208,0.10)' : 'rgba(72,38,18,0.10)'; bx.fillRect(0, y, 128, 1); }
  const [pearl, px] = canvas(256, 256, 1);
  px.fillStyle = '#8b7a5e'; px.fillRect(0, 0, 256, 256);
  px.strokeStyle = 'rgba(242,226,192,0.52)'; px.lineWidth = 1.4;
  for (let y = 0; y < 256; y += 14) for (let x = 0; x < 256; x += 14) { px.beginPath(); px.arc(x + ((y / 14) % 2 ? 7 : 0), y, 6.8, 0, Math.PI * 2); px.stroke(); }
  const polished = flat('rgb(252, 202, 128)', { metal: 1.0, rough: 0.14, box: 0.26 });
  const mine = {
    polished, brushed: pbr(T(brush, { repeat: true }), { metal: 1.0, rough: 0.34, box: 0.22 }),
    dial: pbr(sized(paintStatic3DDial, 1024), { metal: 0.0, rough: 0.12, bias: -0.85 }),
    blued: flat('#17326f', { metal: 1.0, rough: 0.14, box: 0.1 }),
    plate: pbr(sized(paintGermanSilverPlate, 1024), { norMap: T(paintGlashutteNormal(512)), norStr: 0.7, metal: 0.85, rough: 0.34, box: 0.14, bias: -0.6 }),
    perlage: pbr(T(pearl, { repeat: true }), { metal: 0.85, rough: 0.3, box: 0.2 }),
    movGold: flat('rgb(240, 198, 104)', { metal: 1.0, rough: 0.16, box: 0.3 }),
    wheel: pbr(sized(paintSunray, 256), { metal: 0.9, rough: 0.34, box: 0.1 }),
    cock: pbr(sized(paintScrolls, 1024), { metal: 0.85, rough: 0.24, box: 0.3, bias: -0.6 }),
    steel: flat('rgb(188, 196, 208)', { metal: 1.0, rough: 0.16, box: 0.34 }),
    ruby: flat('#b40c34', { metal: 0.12, rough: 0.06 }),
    glass: flat('rgba(220,234,248,.012)', { glass: true, rough: 0.04, opacity: 0.04, depthWrite: false }),
  };
  mats = mine;
  return mats;
}
const PARTS = {
  case: 'polished', band: 'brushed', chain: 'polished', pinion: 'polished', dial_plate: 'dial',
  hand_hour: 'blued', hand_min: 'blued', hand_sec: 'blued', mov_screws: 'blued', mov_mainplate: 'perlage',
  mov_34plate: 'plate', mov_chatons: 'movGold', mov_balance_cock: 'cock', mov_balance_wheel: 'movGold',
  mov_wheels: 'wheel', mov_train: 'movGold', mov_steel: 'steel', mov_rubies: 'ruby', crystal_front: 'glass', crystal_back: 'glass',
};
// (what of the model is the wristwatch's: its case, crown, strap and hands)
const WRIST = /^(case_|crown|strap_|buckle|hand_)/;

// ---------------------------------------------------------------- the case and its chain
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function merged(list) {
  const P = [], N = [], U = [], I = [];
  for (const g of list) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, base = P.length / 3;
    for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); U.push(u.getX(i), u.getY(i)); }
    for (let i = 0; i < g.index.count; i++) I.push(base + g.index.getX(i));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  return g;
}
const turned = (pts, seg = 128) => new THREE.LatheGeometry(pts.map(([a, h]) => new THREE.Vector2(a, h)), seg);
const about = (pts, seg) => turned(pts, seg).rotateX(Math.PI / 2);           // (about z: the case's own turning)
const ZUP = FRONT + REST, MID = ZUP / 2;          // how high the case's middle rests turned over; the bow's plane, as high either way up
const BOW = 42;                                   // how far out the bow's end is, where the chain takes hold
function caseGeo() {
  const out = [
    // (the back's rim round its glass, a step, the bezel over the dial, its inside down to the enamel)
    about([[19.6, -4.4], [19.6, -5.3], [20.1, -5.85], [20.9, -6], [21.8, -5.7], [22.6, -4.95], [23.05, -4], [23.1, -3.5]]),
    about([[23.1, -3.5], [22.75, -3.35], [22.75, -3.1], [23.45, -3]]),
    about([[23.45, 3], [22.75, 3.1], [22.75, 3.35], [23.1, 3.5]]),
    about([[23.1, 3.5], [23.05, 4], [22.6, 4.8], [21.8, 5.5], [20.9, 5.8], [20.35, 5.65], [20.1, 5.2]]),
    about([[20.1, 5.2], [19.85, 4.4], [19.8, 2.6]]),
  ];
  // (the pendant, the crown on it, the bow hung from either side of it)
  const up = [turned([[5.2, 22.4], [3.9, 23.5], [3.1, 25], [3, 26.6]], 40), turned([[3, 26.6], [3.7, 27], [3.8, 27.9], [3.7, 28.8], [2.7, 29.2], [2.5, 29.9]], 40)];
  const crown = turned([[2.3, 29.8], [3.9, 30], [4.75, 30.8], [4.95, 32.2], [4.6, 33.6], [3.7, 34.5], [2, 35], [0, 35.1]], 24 * 7), q = crown.attributes.position;
  for (let i = 0; i < q.count; i++) { const x = q.getX(i), z = q.getZ(i), rr = Math.hypot(x, z); if (rr > 3.8) { const k = 1 + .045 * Math.cos(24 * Math.atan2(z, x)); q.setX(i, x * k); q.setZ(i, z * k); } }
  crown.computeVertexNormals(); up.push(crown);
  const half = [[4.3, 27.9], [6.6, 28.9], [8.3, 31.6], [8.5, 35], [6.9, 38.7], [3.8, 41.2]];
  up.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([...half, [0, BOW], ...half.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => V(x, y, 0))), 90, 1.05, 12));
  for (const s of [-1, 1]) up.push(new THREE.SphereGeometry(1.75, 18, 12).scale(.8, 1, 1).translate(s * 4.3, 27.9, 0));
  for (const g of up) out.push(g.translate(0, 0, MID));
  return merged(out);
}
// the hands, pear-shaped as an old Glashütte watch has them, cut from flat steel and blued: a slim stem out of a round
// boss, the pear, its long tip (len: to the tip, at: the pear's middle, w: half its width, all in the model's mm)
function handGeo(len, at, w, stem, boss, thick, tail = 0) {
  const s = new THREE.Shape(), a = Math.asin(stem / boss), low = at - w * 1.7, side = (k) => {
    if (k > 0) { s.lineTo(stem, low); s.bezierCurveTo(stem * 1.1, at - w * 1.1, w, at - w * .7, w, at); s.bezierCurveTo(w, at + w * .75, stem * 1.5, at + w * 1.1, stem * .95, at + w * 2.1); s.lineTo(.07, len); }
    else { s.lineTo(-.07, len); s.lineTo(-stem * .95, at + w * 2.1); s.bezierCurveTo(-stem * 1.5, at + w * 1.1, -w, at + w * .75, -w, at); s.bezierCurveTo(-w, at - w * .7, -stem * 1.1, at - w * 1.1, -stem, low); }
  };
  s.moveTo(Math.sin(a) * boss, Math.cos(a) * boss); side(1); side(-1);
  s.lineTo(-Math.sin(a) * boss, Math.cos(a) * boss);
  if (tail) { s.absarc(0, 0, boss, Math.PI / 2 + a, Math.PI * 1.5 - a, false); s.lineTo(-stem, -tail); s.lineTo(stem, -tail); s.absarc(0, 0, boss, -Math.PI / 2 + a, Math.PI / 2 - a, false); }
  else s.absarc(0, 0, boss, Math.PI / 2 + a, Math.PI * 2.5 - a, false);
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: .05, bevelSize: .05, bevelOffset: -.05, bevelSegments: 2, curveSegments: 14 });
  // (the outline it casts its shadow by, watchshadow.js: the shape's own, no point twice)
  g.userData.outline = s.getPoints(6).filter((p, i, a) => p.distanceTo(a[(i || a.length) - 1]) > 1e-4);
  return g;
}
const bandGeo = () => about([[23.45, -3], [23.6, -1.5], [23.62, 0], [23.6, 1.5], [23.45, 3]]);
// the chain: its links laid along a line on the desk, each a quarter turned from the last, a swivel at the bow and the
// bar for the buttonhole at its far end. along: how far out each point of it is
const LAID = [[0, 47], [3.5, 52], [11.5, 57.5], [17.5, 66], [15.5, 76], [5, 82], [-7.5, 84.5], [-17, 90], [-18, 99], [-9.5, 104], [1, 101.5]];
function chainGeo() {
  const low = REST + 1.5, list = [], add = (g, d) => { g.userData.d = d; list.push(g); };
  const line = new THREE.CatmullRomCurve3(LAID.map(([x, y], i) => V(x, y, i ? low : MID - 1.6))), len = line.getLength(), n = Math.round(len / 3.05);
  const place = (g, at, dir, roll) => { const x = dir.clone().normalize(), z = V(0, 0, 1).addScaledVector(x, -x.z).normalize(), y = z.clone().cross(x);
    return g.applyMatrix4(new THREE.Matrix4().makeRotationX(roll)).applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(at)); };
  add(new THREE.TorusGeometry(2.1, .55, 10, 28).rotateY(Math.PI / 2).rotateY(.5).translate(0, BOW + 2, MID), 0);
  for (let i = 0; i <= n; i++) { const t = i / n; add(place(new THREE.TorusGeometry(1.32, .44, 8, 18).scale(1.55, 1, 1), line.getPointAt(t), line.getTangentAt(t), i % 2 ? .78 : -.78), t * len); }
  const e = line.getPointAt(1), dir = line.getTangentAt(1);
  const bar = turned([[0, -10.5], [.9, -10.2], [1.35, -9.3], [.95, -8.3], [.85, -2], [1.3, -1], [1.3, 1], [.85, 2], [.95, 8.3], [1.35, 9.3], [.9, 10.2], [0, 10.5]], 18);
  add(bar.rotateZ(Math.atan2(dir.y, dir.x) - .35).translate(e.x + dir.x * 3.6, e.y + dir.y * 3.6, REST + 1.4), len);
  const g = merged(list), along = [];
  for (const q of list) for (let i = 0; i < q.attributes.position.count; i++) along.push(q.userData.d);
  g.userData.along = along;
  return g;
}

// ---------------------------------------------------------------- turning it over
// As one turns a watch over on a desk: taken up by the case, the chain hanging from its bow with the rest of it still
// lying on the wood; rolled over in the fingers; set down again.
const HIGH = 30;                                  // mm the case is lifted
const REACH = 58;                                 // how far along the chain the lift is felt
const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lifted = (p) => HIGH * ease(0, .3, p) * (1 - ease(.62, .87, p));
const rolled = (p) => { const t = Math.min(1, Math.max(0, (p - .15) / .57)); return t * t * t * (10 + t * (6 * t - 15)); };
const felt = (d) => (1 - ease(0, REACH, d)) ** 1.4;
function hung(geo) {
  const p = geo.attributes.position, was = p.array.slice(), k = geo.userData.along.map(felt);
  return (high) => { for (let i = 0; i < p.count; i++) p.setZ(i, was[3 * i + 2] + high * k[i]); p.needsUpdate = true; };
}

// the shadow it leaves on the desk, from its own outline: each triangle laid down on the desk, the
// darker the nearer it lies, then softened twice (a close one where it touches, a wider one round it);
// `turned`: the outline of it lying on its other side
const PAD = 12, FINE = 2.5;
function bakeShadow(parts, turned) {                // (the case a ring of gold: its shadow a disc's)
  const S = FINE, m = PAD, [x0, x1, y0, y1] = EXTENT, w = Math.ceil((x1 - x0 + 2 * m) * S), h = Math.ceil((y1 - y0 + 2 * m) * S);
  const flat = document.createElement('canvas'); flat.width = w; flat.height = h;
  const f = flat.getContext('2d');
  const levels = [[], [], []];                       // near the desk, the chain, the case
  for (const { name, geo } of parts) {
    if (name !== 'case' && name !== 'band' && name !== 'chain') continue;
    const p = geo.attributes.position, ix = geo.index, laid = name === 'chain';
    for (let i = 0, n = ix ? ix.count : p.count; i < n; i += 3) {
      const v = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k));
      let z = (p.getZ(v[0]) + p.getZ(v[1]) + p.getZ(v[2])) / 3;
      if (turned && !laid) z = ZUP - z;
      z -= REST;
      levels[z < 1.6 ? 0 : z < 4 ? 1 : 2].push(v.map((j) => [((turned && !laid ? -p.getX(j) : p.getX(j)) - x0 + m) * S, (y1 - p.getY(j) + m) * S]));
    }
  }
  levels[1].push(...Array.from({ length: 64 }, (_, i) => [0, i, i + 1].map((k, j) => (j ? [(Math.cos(k / 32 * Math.PI) * 21 - x0 + m) * S, (y1 - Math.sin(k / 32 * Math.PI) * 21 + m) * S] : [(m - x0) * S, (y1 + m) * S]))));
  // (sixty triangles a path: all of them in one took a second, a path's cost growing faster than what is in it)
  const put = (g, tris) => {
    g.lineWidth = 0.8;
    for (let i = 0; i < tris.length; i += 60) {
      g.beginPath();
      for (const [a, b, c] of tris.slice(i, i + 60)) { g.moveTo(...a); g.lineTo(...b); g.lineTo(...c); g.closePath(); }
      g.fill(); g.stroke();
    }
  };
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const o = out.getContext('2d');
  f.fillStyle = f.strokeStyle = '#000';
  // (what is near the desk, softened a little; then the case put to it, softened more)
  for (const [near, blur, alpha] of [[[levels[0], levels[1]], 0.55 * S, 0.5], [[levels[2]], 2.6 * S, 0.42]]) {
    for (const tris of near) put(f, tris);
    o.filter = `blur(${blur}px)`; o.globalAlpha = alpha; o.drawImage(flat, 0, 0);
  }
  return out;
}
// the plane the shadow lies on, in small squares: under what is lifted it goes out from under, fades
// and spreads, and narrows where that is turned on edge
function shadowMesh(kit, parts) {
  const [x0, x1, y0, y1] = EXTENT, w = Math.ceil((x1 - x0 + 2 * PAD) * FINE) / FINE, h = Math.ceil((y1 - y0 + 2 * PAD) * FINE) / FINE;
  const geo = new THREE.PlaneGeometry(w, h, 24, 128).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  const p = geo.attributes.position, home = p.array.slice(), how = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  geo.setAttribute('how', how);
  const tex = (turned) => { const t = kit.T(bakeShadow(parts, turned)); t.flipY = true; t.premultiplyAlpha = false; t.needsUpdate = true; return { value: t }; };
  // (the shadow of it turned over is not seen until it is: baked when it is first wanted — the turn's first frame, or an idle moment —
  // not in the opening, where each of the two takes some 0.3 s; till then a clear pixel stands in, and its weight is 0)
  const clear = new THREE.DataTexture(new Uint8Array(4), 1, 1); clear.needsUpdate = true;
  const down = { value: clear };
  const need = () => { if (down.value === clear) down.value = tex(true).value; };
  const mat = new THREE.ShaderMaterial({
    uniforms: { up: tex(false), down },
    vertexShader: `attribute vec3 how; varying vec2 vUv; varying vec3 vHow;
      void main() { vUv = uv; vHow = how; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D up, down; varying vec2 vUv; varying vec3 vHow;
      void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, mix(texture2D(up, vUv, vHow.z).a, texture2D(down, vUv, vHow.z).a, vHow.x) * vHow.y); }`,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1; mesh.frustumCulled = false; mesh.position.z = REST + 0.05;
  const bend = (head, toLight) => {
    const z = Math.max(0.3, toLight[2]), dx = -toLight[0] / z, dy = -toLight[1] / z, wide = Math.max(.34, Math.abs(Math.cos(head.roll)));
    for (let i = 0; i < p.count; i++) {
      const x = home[3 * i], y = home[3 * i + 1], k = felt(Math.max(0, y - BOW) * 1.4), off = head.off * k;
      p.setXY(i, x * (1 + (wide - 1) * (1 - ease(BOW - 6, BOW + 4, y))) + dx * (3 + off), y + dy * (3 + off));
      how.setXYZ(i, ease(.4, .6, head.roll / Math.PI), 1 - .55 * Math.min(1, off / HIGH), off / 6.5);
    }
    p.needsUpdate = how.needsUpdate = true;
  };
  return { mesh, bend, need };
}

// One watch to be drawn: its group (the shadow on the desk, and the watch over it). pose(now, turn,
// toLight, swell) sets the hands and balance to the time; turns it over (turn: { to: 0 dial up or 1
// down, p: how far gone, 1 when there }); and throws its shadow away from the light (toLight: unit,
// model axes). swell: for a view without perspective, how much the lifted watch grows, a mm lifted.
export function makeWatch(kit) {
  const g = new THREE.Group(), head = new THREE.Group(), core = new THREE.Group();
  core.scale.setScalar(G);
  head.add(core); g.add(head);
  const M = materials(kit);
  let hour = null, minute = null, second = null, balance = null, shadow = null, chain = null, inner = null;
  const meshes = {};
  const ready = loadGLB('assets/models/lange1815.glb?v=4').then(({ parts }) => {
    for (const { name, geo } of parts) {
      if (WRIST.test(name)) continue;
      const mesh = new THREE.Mesh(geo, M[PARTS[name] || 'polished']);
      mesh.renderOrder = name.startsWith('crystal') ? 6 : 4;
      if (name === 'mov_balance_wheel') { mesh.position.set(8.6 * K, 8.6 * K, -3.35 * K); balance = mesh; }
      core.add(mesh);
      meshes[name] = mesh;
    }
    const hand = (geo, y, z) => { const m = new THREE.Mesh(geo, M.blued); m.position.set(0, y, z); m.renderOrder = 5; core.add(m); return m; };
    hour = hand(handGeo(9, 5.9, 1.25, .3, 1.05, .12), 0, 2.9);
    minute = hand(handGeo(14, 9.6, .92, .24, .85, .12), 0, 3.2);
    second = hand(handGeo(3.9, 2.3, .2, .09, .42, .06, 1.4), -26.8 * .445 * K, 2.6);
    const made = [['case', caseGeo()], ['band', bandGeo()], ['chain', chainGeo()]].map(([name, geo]) => ({ name, geo }));
    for (const { name, geo } of made) {
      const mesh = new THREE.Mesh(geo, M[PARTS[name]]);
      mesh.renderOrder = 4;
      if (name === 'chain') { mesh.frustumCulled = false; chain = hung(geo); g.add(mesh); } else head.add(mesh);
    }
    inner = watchShadows(core, meshes, [hour, minute, second]);
    shadow = shadowMesh(kit, made);
    g.add(shadow.mesh);
    bent = lit = '';
    window.Sched?.later(() => shadow.need(), { key: 'watch:down', prio: 9, delay: 1500 });
  });
  let bent = '', lit = '';
  function pose(now, turn = { to: 0, p: 1 }, toLight = [-0.4, -0.52, 0.76], swell = 0) {
    const t = escapementTime(now);
    if (hour) hour.rotation.z = -(t.hr / 12) * Math.PI * 2;
    if (minute) minute.rotation.z = -(t.min / 60) * Math.PI * 2;
    if (second) second.rotation.z = -(t.sec / 60) * Math.PI * 2;
    if (balance) balance.rotation.z = t.osc * 2.15;
    const to = turn.to, p = turn.p, from = p < 1 ? 1 - to : to;
    const r = rolled(p), high = lifted(p), face = from + (to - from) * r;
    // (the case: rolled about the line of its 12 and 6; laid on its other side, it rests on the glass over the dial)
    head.rotation.y = face * Math.PI;
    head.position.z = face * ZUP + high;
    head.scale.setScalar(1 + high * swell);
    const key = p < 1 ? `${to}:${p.toFixed(4)}` : `${to}`;
    if (key !== bent) {
      bent = key; lit = '';
      chain?.(p < 1 ? high : 0);
    }
    inner?.update(head.rotation.y, toLight, kit.LU.lampS.value.w >= 0.5);
    const l = toLight.map((v) => v.toFixed(3)).join();
    if (shadow && (to || p < 1)) shadow.need();
    if (shadow && l !== lit) { lit = l; shadow.bend({ roll: face * Math.PI, off: high }, toLight); }
  }
  return { group: g, pose, ready };
}
