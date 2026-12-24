// What is seen out of the study's window.
//
// With a photograph in web/assets/view (tools/study_assets: Coniston Water from Brantwood, or one of
// your own): the photograph, seen with its depth, so that the near of it moves against the far as the
// eye moves (as a spatial photo does); graded to dusk and night, with lamps lit across the water.
//
// Without one, a painted garden: behind a stone terrace, lawn, a gravel walk, trees, woods and hills
// far off, a church among them, and the sky over it all; by day with clouds drifting, at dusk the sun
// low, by night the moon and stars and a lit window across the valley.
//
// For that, one pane set behind the window, drawn by following the line of sight from the eye through each of
// its points out into the world (metres: x right, y out of the window, z up off the desk): so it all
// stands at its distances, the near passing the far as the eye moves. The trees, the balustrade and
// the borders are painted once, leaf by leaf, each on a plane at its distance; the sky, the ground and
// the hills worked out where the line meets them.
import * as THREE from './vendor/three.module.js';
import { starMap, CELL, WIDE } from './stars.js?v=1798115315';
import { effectiveSunDate } from './solar.js?v=1798115315';
import { skyMode } from './daytime.js?v=1798115315';
import { forever } from './letgo.js?v=1798115315';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
function rand(seed) { let h = seed >>> 0 || 1; return () => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h ^= h + Math.imul(h ^ (h >>> 7), 61); return ((h ^ (h >>> 14)) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------------ painting
// a plane's picture: w x h metres of it (x from x0, z from z0 up), ppm pixels a metre
function plane(x0, x1, z0, z1, px) {
  const ppm = px / (x1 - x0), c = document.createElement('canvas');
  c.width = px; c.height = Math.ceil((z1 - z0) * ppm);
  const x = c.getContext('2d');
  const at = (mx, mz) => [(mx - x0) * ppm, c.height - (mz - z0) * ppm];
  return { c, x, ppm, at, box: [x0, x1, z0, z0 + c.height / ppm] };
}
// leaves in their colours: dark in the shade, mid, lit
const GREENS = {
  oak: [[34, 52, 24], [78, 104, 38], [160, 176, 78]],
  lime: [[48, 68, 26], [104, 134, 44], [186, 196, 90]],
  yew: [[16, 30, 18], [40, 62, 32], [92, 114, 58]],
  poplar: [[40, 58, 30], [86, 112, 50], [150, 166, 88]],
  copper: [[48, 22, 20], [106, 46, 34], [176, 98, 58]],
  box: [[30, 46, 22], [68, 90, 36], [132, 148, 70]],
  willow: [[58, 76, 36], [118, 140, 62], [188, 198, 110]],
};
const tone = (pal, t) => (t < .5 ? lerp(pal[0], pal[1], clamp(t * 2, 0, 1)) : lerp(pal[1], pal[2], clamp(t * 2 - 1, 0, 1)));
// a crown of leaves about (cx, cz) metres, rx by rz: clumps, back ones first, each lit from above and
// left and made of its leaves one by one
export function crown(P, cx, cz, rx, rz, pal, r, { clumps = 70, leaf = .12, density = 1, airy = 0 } = {}) {
  const { x, ppm, at } = P;
  const list = [];
  for (let i = 0; i < clumps; i++) {
    const a = r() * Math.PI * 2, q = Math.sqrt(r()) * (.82 + .18 * r());
    list.push({ x: cx + Math.cos(a) * rx * q, z: cz + Math.sin(a) * rz * q, d: r(), s: (.16 + r() * .14) * Math.min(rx, rz) });
  }
  list.sort((a, b) => a.d - b.d || b.z - a.z);
  for (const k of list) {
    const lit = clamp(.46 - (k.x - cx) / rx * .22 + (k.z - cz) / rz * .38 + (k.d - .5) * .34, 0, 1);
    const [px, py] = at(k.x, k.z), cr = k.s * ppm;
    if (!airy) { x.fillStyle = rgb(tone(pal, lit * .35), .85); x.beginPath(); for (let j = 0; j < 5; j++) { const a = j * 1.257 + r(), ex = Math.cos(a) * cr * .34, ey = Math.sin(a) * cr * .27, w = cr * (.4 + r() * .16); x.moveTo(px + ex + w, py + ey); x.ellipse(px + ex, py + ey, w, w * .8, 0, 0, 7); } x.fill(); }
    const n = Math.round(density * clamp(cr * cr / ((leaf * ppm) ** 2 + 1) * 2.5, 16, 200));
    for (let j = 0; j < n; j++) {
      const a = r() * Math.PI * 2, q = Math.sqrt(r()) * 1.12, ox = Math.cos(a) * q, oy = Math.sin(a) * q * .84;
      const t = clamp(lit - ox * .18 - oy * .34 + (r() - .5) * .28, 0, 1);
      const L = leaf * ppm * (.55 + r() * .6);
      x.fillStyle = rgb(tone(pal, t), .92);
      x.beginPath(); x.ellipse(px + ox * cr, py + oy * cr, Math.max(.8, L * .62), Math.max(.6, L * .36), r() * 3.14, 0, 7); x.fill();
    }
  }
}
// a trunk and its boughs, tapering up from the ground at (bx, bz) to h
function trunk(P, bx, bz, h, w, r, bough = []) {
  const { x, ppm, at } = P;
  const bark = (x0) => { const g = x.createLinearGradient(x0 - w * ppm / 2, 0, x0 + w * ppm / 2, 0); g.addColorStop(0, 'rgb(112,92,68)'); g.addColorStop(.45, 'rgb(76,60,44)'); g.addColorStop(1, 'rgb(34,26,20)'); return g; };
  const [px, py] = at(bx, bz), [, qy] = at(bx, bz + h);
  x.fillStyle = bark(px); x.beginPath();
  x.moveTo(px - w * ppm * .75, py); x.quadraticCurveTo(px - w * ppm * .4, (py + qy) / 2, px - w * ppm * .28, qy);
  x.lineTo(px + w * ppm * .28, qy); x.quadraticCurveTo(px + w * ppm * .42, (py + qy) / 2, px + w * ppm * .8, py); x.closePath(); x.fill();
  for (let i = 0; i < 30; i++) { x.strokeStyle = `rgba(24,16,10,${.2 + r() * .3})`; x.lineWidth = Math.max(.6, ppm * .02); const ox = (r() - .5) * w * ppm; x.beginPath(); x.moveTo(px + ox, py - r() * (py - qy)); x.lineTo(px + ox * .8, py - r() * (py - qy)); x.stroke(); }
  x.lineCap = 'round';
  for (const [tx, tz, t = .45] of bough) {
    const [ax, ay] = at(bx, bz + h * t), [ex, ey] = at(tx, tz);
    for (let k = 0; k < 10; k++) {
      const u = k / 10, v = (k + 1) / 10, bz_ = (s) => [(1 - s) ** 2 * ax + 2 * s * (1 - s) * ax + s * s * ex, (1 - s) ** 2 * ay + 2 * s * (1 - s) * (ey + (ay - ey) * .35) + s * s * ey];
      x.strokeStyle = 'rgb(62,48,34)'; x.lineWidth = Math.max(.7, w * ppm * .42 * (1 - u * .85));
      x.beginPath(); x.moveTo(...bz_(u)); x.lineTo(...bz_(v)); x.stroke();
    }
  }
}
// a broad tree: trunk, boughs into the crown, the crown in a few masses
function tree(P, bx, bz, h, w, pal, r, o = {}) {
  const masses = [[0, .68, .5, .32], [-.27, .55, .3, .22], [.28, .57, .32, .23], [-.12, .8, .28, .2], [.16, .78, .26, .19]];
  trunk(P, bx, bz, h * .46, w * .075, r, masses.slice(1).map(([dx, dz]) => [bx + dx * w, bz + dz * h, .62 + r() * .3]));
  for (const [dx, dz, rx, rz] of [masses[1], masses[2], masses[0], masses[3], masses[4]]) crown(P, bx + dx * w, bz + dz * h, rx * w, rz * h, pal, r, o);
}
// a poplar: tall and narrow, leaves to the ground
function poplar(P, bx, bz, h, w, pal, r, o = {}) {
  trunk(P, bx, bz, h * .3, w * .12, r);
  for (let k = 0; k < 5; k++) { const t = k / 4; crown(P, bx + (r() - .5) * w * .12, bz + h * (.24 + t * .66), w * (.48 - t * t * .3), h * .17, pal, r, { clumps: 22, ...o }); }
}
// blooms scattered over a bush: each a loose head of petals about its heart, shaded below
function blooms(P, cx, cz, rx, rz, cols, n, size, r) {
  const { x, ppm, at } = P;
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, q = Math.sqrt(r()), [px, py] = at(cx + Math.cos(a) * rx * q, cz + Math.sin(a) * rz * q);
    const c = cols[Math.floor(r() * cols.length)], s = size * ppm * (.55 + r() * .6), turn = r() * 6.3;
    x.fillStyle = rgb(c.map((v) => v * .48), .8); x.beginPath(); x.ellipse(px + s * .15, py + s * .3, s * .85, s * .6, 0, 0, 7); x.fill();
    for (let k = 0; k < 7; k++) {
      const b = turn + k / 7 * 6.28 + r() * .5, d = s * (.3 + r() * .35), t = .82 + r() * .3 - Math.sin(b) * .12;
      x.fillStyle = rgb(c.map((v) => Math.min(255, v * t)), .9);
      x.beginPath(); x.ellipse(px + Math.cos(b) * d, py + Math.sin(b) * d * .8, s * (.34 + r() * .2), s * (.22 + r() * .12), b + (r() - .5), 0, 7); x.fill();
    }
    x.fillStyle = rgb(c.map((v) => v * .6), .75); x.beginPath(); x.ellipse(px, py - s * .06, s * .24, s * .18, 0, 0, 7); x.fill();
  }
}
// the woods a long way off, a church among them with its spire, a farm
function paintFar() {
  const P = plane(-62, 62, -1.1, 21, 2048), r = rand(5), { x, at, ppm } = P;
  // (the church across the fields: a buttressed tower of weathered stone, battlemented, its louvred
  // bell openings and clock, a slate spire and vane; the nave under its slates beside it)
  const stone = (mx0, mx1, mz0, mz1, c) => { const [a, b] = at(mx0, mz1), [d, e] = at(mx1, mz0); const g = x.createLinearGradient(a, 0, d, 0); g.addColorStop(0, rgb(c.map((v) => v * 1.08))); g.addColorStop(.7, rgb(c.map((v) => v * .9))); g.addColorStop(1, rgb(c.map((v) => v * .68))); x.fillStyle = g; x.fillRect(a, b, d - a, e - b);
    x.save(); x.beginPath(); x.rect(a, b, d - a, e - b); x.clip(); for (let i = 0; i < (d - a) * (e - b) / 14; i++) { x.fillStyle = r() < .55 ? `rgba(70,58,40,${.08 + r() * .2})` : `rgba(236,224,196,${.06 + r() * .16})`; x.fillRect(a + r() * (d - a), b + r() * (e - b), 1 + r() * 3, .8 + r()); } x.restore(); };
  const poly = (pts, fill) => { x.fillStyle = fill; x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(...at(...p)) : x.moveTo(...at(...p)))); x.closePath(); x.fill(); };
  const lancet = (mx, mz, w, h, fill) => { x.fillStyle = fill; x.beginPath(); x.moveTo(...at(mx - w / 2, mz)); x.lineTo(...at(mx - w / 2, mz + h * .68)); x.quadraticCurveTo(...at(mx - w / 2, mz + h * .94), ...at(mx, mz + h)); x.quadraticCurveTo(...at(mx + w / 2, mz + h * .94), ...at(mx + w / 2, mz + h * .68)); x.lineTo(...at(mx + w / 2, mz)); x.fill(); };
  // (the nave first, the tower before its west end; drawn a little smaller, among the trees)
  x.save(); { const [bx, bz] = at(13.9, -1); x.translate(bx, bz); x.scale(.84, .84); x.translate(-bx, -bz); }
  stone(15.2, 23, -1, 4.2, [142, 128, 104]);
  poly([[15, 4.2], [18.9, 6.6], [23.4, 4.2]], 'rgb(86,80,84)');
  for (let k = 0; k < 14; k++) { x.strokeStyle = 'rgba(40,34,40,.35)'; x.lineWidth = .6; x.beginPath(); x.moveTo(...at(15 + k * .28, 4.2 + k * .17)); x.lineTo(...at(23.4 - k * .3, 4.2 + k * .17)); x.stroke(); }
  for (const mx of [16.6, 18.4, 20.2, 22]) lancet(mx, .9, .55, 2.1, 'rgb(52,46,44)');
  stone(12.5, 15.3, -1, 8.2, [154, 140, 114]);
  for (const [mx0, mx1] of [[12.2, 12.62], [15.18, 15.6]]) { stone(mx0, mx1, -1, 4.6, [140, 126, 102]); poly([[mx0, 4.6], [(mx0 + mx1) / 2, 5.3], [mx1, 4.6]], 'rgb(150,138,114)'); }
  for (const mz of [4.9, 8.2]) stone(12.35, 15.45, mz, mz + .22, [182, 170, 144]);
  for (let k = 0; k < 6; k++) stone(12.45 + k * .52, 12.72 + k * .52, 8.42, 8.9, [168, 154, 128]);
  for (const mx of [13.42, 14.38]) { lancet(mx, 5.6, .62, 1.9, 'rgb(170,156,130)'); lancet(mx, 5.68, .46, 1.68, 'rgb(48,40,36)'); for (let k = 0; k < 6; k++) { x.strokeStyle = 'rgba(150,134,110,.8)'; x.lineWidth = .8; x.beginPath(); x.moveTo(...at(mx - .22, 5.85 + k * .2)); x.lineTo(...at(mx + .22, 5.95 + k * .2)); x.stroke(); } }
  { const [cx, cy] = at(13.9, 3.6), R = .46 * ppm; x.fillStyle = 'rgb(40,46,72)'; x.beginPath(); x.arc(cx, cy, R, 0, 7); x.fill(); x.strokeStyle = 'rgb(204,170,96)'; x.lineWidth = Math.max(1, .06 * ppm); x.stroke(); x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx, cy - R * .78); x.moveTo(cx, cy); x.lineTo(cx + R * .52, cy + R * .1); x.stroke(); }
  lancet(13.9, -1, 1, 2.9, 'rgb(62,44,30)');
  poly([[12.75, 8.42], [13.9, 13.4], [15.05, 8.42]], 'rgb(84,80,88)');
  poly([[13.9, 13.4], [15.05, 8.42], [14.2, 8.42]], 'rgb(60,56,64)');
  x.strokeStyle = 'rgb(112,92,52)'; x.lineWidth = Math.max(.8, .07 * ppm); x.beginPath(); x.moveTo(...at(13.9, 13.3)); x.lineTo(...at(13.9, 14.3)); x.moveTo(...at(13.6, 13.95)); x.lineTo(...at(14.25, 13.95)); x.stroke();
  x.restore();
  // (a farmhouse, warm brick under tiles: its window lit at night, outdoor.js)
  stone(-15, -9, -1, 3.4, [156, 98, 70]);
  x.fillStyle = 'rgb(110,60,42)'; x.beginPath(); x.moveTo(...at(-15.6, 3.4)); x.lineTo(...at(-12, 5.8)); x.lineTo(...at(-8.4, 3.4)); x.closePath(); x.fill();
  stone(-14.2, -13.4, 4, 6.4, [120, 74, 56]);
  for (let k = 1; k < 8; k++) { const z = 3.4 + k * .3, in_ = (z - 3.4) * 1.5; x.strokeStyle = 'rgba(40,20,14,.4)'; x.lineWidth = .7; x.beginPath(); x.moveTo(...at(-15.6 + in_, z)); x.lineTo(...at(-8.4 - in_, z)); x.stroke(); }
  for (const mx of [-13.6, -10.8]) { const [a, b] = at(mx - .3, 2.5), [c, d] = at(mx + .3, 1.5); x.fillStyle = 'rgb(52,40,34)'; x.fillRect(a, b, c - a, d - b); x.strokeStyle = 'rgb(212,200,178)'; x.lineWidth = .08 * ppm; x.strokeRect(a, b, c - a, d - b); x.beginPath(); x.moveTo((a + c) / 2, b); x.lineTo((a + c) / 2, d); x.moveTo(a, (b + d) / 2); x.lineTo(c, (b + d) / 2); x.stroke(); }
  { const [a, b] = at(-12.6, 1), [c, d] = at(-11.8, -1); x.fillStyle = 'rgb(74,52,36)'; x.fillRect(a, b, c - a, d - b); }
  // (the woods: copses of many kinds, gaps between them where the church and the farm show)
  const pals = [GREENS.oak, GREENS.lime, GREENS.yew, GREENS.poplar, GREENS.oak, GREENS.copper];
  for (let i = 0; i < 70; i++) {
    const mx = -62 + r() * 124;
    const gap = (mx > 8 && mx < 24) || (mx > -17 && mx < -7);
    const pal = pals[Math.floor(r() * pals.length)];
    if (!gap) {
      if (r() < .16) poplar(P, mx, -1.1, 8 + r() * 5, 2 + r(), GREENS.poplar, r, { leaf: .26 });
      else crown(P, mx, 1.8 + r() * 3, 2.5 + r() * 3, 2 + r() * 2.6, pal, r, { clumps: 26, leaf: .3 });
    }
    crown(P, mx + (r() - .5) * 4, .2 + r() * .6, 2 + r() * 2.2, .9 + r() * .8, GREENS.oak, r, { clumps: 12, leaf: .28 });
  }
  return P;
}
// the trees of the garden, left and right of its middle, which is left open to the woods; shrubs
function paintMid() {
  const P = plane(-16, 16, -1.1, 12, 2048), r = rand(11);
  tree(P, -9.2, -1.05, 10.6, 9.4, GREENS.oak, r, { leaf: .16 });
  tree(P, 10.6, -1.05, 10, 7.6, GREENS.lime, r, { leaf: .15 });
  poplar(P, 6.2, -1.05, 7.4, 1.7, GREENS.poplar, r, { leaf: .13 });
  tree(P, -14.8, -1.05, 7, 5.5, GREENS.copper, r, { leaf: .15 });
  // (a clipped yew hedge each side, a gate's gap in the middle)
  for (const [a, b] of [[-16, -3.2], [3.4, 16]]) {
    for (let mx = a; mx < b; mx += .55) crown(P, mx, -.62 + Math.sin(mx * 3) * .02, .48, .46, GREENS.yew, r, { clumps: 8, leaf: .09 });
  }
  for (const mx of [-3.1, 3.3]) { for (let k = 0; k < 6; k++) crown(P, mx, -.7 + k * .3, .34 - k * .035, .24, GREENS.yew, r, { clumps: 8, leaf: .08 }); }
  lampPost(P, 1.3);
  for (const [mx, s] of [[-5.6, 1.1], [8.4, 1.3], [-12, 1.5], [13.6, 1.2]]) { crown(P, mx, -.4, s, s * .72, GREENS.box, r, { clumps: 22, leaf: .1 }); blooms(P, mx, -.2, s * .8, s * .45, [[226, 214, 228], [190, 160, 206], [236, 232, 222]], 60, .07, r); }
  return P;
}
// a lamp of cast iron on its post: fluted foot, tapering shaft, the lantern's four panes and cap
function lampPost(P, mx) {
  const { x, at, ppm } = P;
  const iron = (mx0, mx1) => { const g = x.createLinearGradient(at(mx0, 0)[0], 0, at(mx1, 0)[0], 0); g.addColorStop(0, 'rgb(70,78,70)'); g.addColorStop(.35, 'rgb(36,44,38)'); g.addColorStop(1, 'rgb(14,18,15)'); return g; };
  const shape = (pts, fill) => { x.fillStyle = fill; x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(...at(...p)) : x.moveTo(...at(...p)))); x.closePath(); x.fill(); };
  const turned = (prof) => shape([...prof.map(([z, w]) => [mx - w, z]), ...prof.slice().reverse().map(([z, w]) => [mx + w, z])], iron(mx - .12, mx + .12));
  turned([[-1.05, .12], [-.95, .12], [-.9, .08], [-.7, .07], [-.64, .045], [.78, .03], [.8, .055], [.84, .055], [.86, .028], [.9, .028], [.92, .09], [.95, .09]]);
  shape([[mx - .1, .95], [mx - .15, 1.25], [mx + .15, 1.25], [mx + .1, .95]], 'rgb(168,176,150)');
  x.strokeStyle = 'rgb(22,28,23)'; x.lineWidth = .022 * ppm;
  for (const [a, b] of [[-.1, -.15], [0, 0], [.1, .15]]) { x.beginPath(); x.moveTo(...at(mx + a, .95)); x.lineTo(...at(mx + b, 1.25)); x.stroke(); }
  shape([[mx - .2, 1.25], [mx - .17, 1.29], [mx - .04, 1.42], [mx + .04, 1.42], [mx + .17, 1.29], [mx + .2, 1.25]], iron(mx - .2, mx + .2));
  turned([[1.42, .025], [1.46, .045], [1.5, .018], [1.55, .01]]);
}
// the borders beyond the terrace: shrubs and flowers either side of the walk, standard roses
function paintNear() {
  const P = plane(-9, 9, -1.1, 2.8, 2048), r = rand(23);
  const roses = [[196, 46, 62], [222, 112, 126], [236, 190, 186], [240, 226, 206], [176, 30, 48]];
  const flowers = [[108, 96, 186], [150, 122, 204], [224, 178, 64], [236, 232, 214], [204, 90, 54]];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 16; i++) {
      const mx = s * (1.75 + i * .46 + r() * .2), sz = .26 + r() * .26 + (i > 9 ? .15 : 0);
      crown(P, mx, -.9 + sz * .55, sz, sz * .7, r() < .3 ? GREENS.lime : GREENS.box, r, { clumps: 16, leaf: .055 });
      if (r() < .75) blooms(P, mx, -.82 + sz * .72, sz * .85, sz * .45, r() < .5 ? roses : flowers, 14 + (r() * 20 | 0), .028 + r() * .014, r);
    }
    // (standard roses by the walk: a stem, its head full of bloom)
    for (const mx of [s * 1.55, s * 4.4]) {
      trunk(P, mx, -1.05, 1.75, .05, r);
      crown(P, mx, .86, .36, .32, GREENS.box, r, { clumps: 20, leaf: .05 });
      blooms(P, mx, .88, .32, .28, s < 0 ? roses.slice(0, 3) : [[232, 176, 180], [242, 224, 214], [214, 96, 110]], 38, .04, r);
    }
  }
  return P;
}
// the terrace's balustrade of weathered stone, vases on its piers with geraniums
function paintBalustrade() {
  const P = plane(-4.6, 4.6, -.82, .46, 2048), { x, at, ppm } = P, r = rand(31);
  const Z0 = -.8;
  const shade = (mx0, mx1, c0 = [214, 204, 184], c1 = [128, 116, 98]) => { const g = x.createLinearGradient(at(mx0, 0)[0], 0, at(mx1, 0)[0], 0); g.addColorStop(0, rgb(c0.map((v) => v * .92))); g.addColorStop(.3, rgb(c0)); g.addColorStop(.75, rgb(lerp(c0, c1, .55))); g.addColorStop(1, rgb(c1)); return g; };
  const block = (mx0, mx1, mz0, mz1, c0, c1) => { const [a, b] = at(mx0, mz1), [c, d] = at(mx1, mz0); x.fillStyle = shade(mx0, mx1, c0, c1); x.fillRect(a, b, c - a, d - b); x.fillStyle = 'rgba(255,248,230,.35)'; x.fillRect(a, b, c - a, Math.max(1, .008 * ppm)); x.fillStyle = 'rgba(60,45,30,.4)'; x.fillRect(a, d - Math.max(1, .01 * ppm), c - a, Math.max(1, .01 * ppm)); };
  const baluster = (mx) => {
    const prof = [[0, .036], [.04, .036], [.06, .022], [.1, .03], [.2, .062], [.28, .064], [.36, .046], [.44, .024], [.52, .02], [.57, .028], [.6, .036], [.62, .036]];
    x.beginPath();
    prof.forEach(([z, w], i) => { const p = at(mx - w, Z0 + .1 + z); i ? x.lineTo(...p) : x.moveTo(...p); });
    for (let i = prof.length - 1; i >= 0; i--) x.lineTo(...at(mx + prof[i][1], Z0 + .1 + prof[i][0]));
    x.closePath(); x.fillStyle = shade(mx - .066, mx + .066); x.fill();
  };
  block(-4.6, 4.6, Z0, Z0 + .1);                         // (the plinth)
  for (let mx = -4.55; mx < 4.6; mx += .19) baluster(mx);
  block(-4.6, 4.6, Z0 + .72, Z0 + .76, [200, 190, 170]);
  block(-4.6, 4.6, Z0 + .76, Z0 + .85, [222, 212, 192]);  // (the coping)
  for (const mx of [-3.3, -1.35, 1.35, 3.3]) {
    block(mx - .17, mx + .17, Z0, Z0 + .86);
    block(mx - .2, mx + .2, Z0 + .86, Z0 + .92, [226, 216, 196]);
    // (the vase: its foot, its bowl and lip)
    const prof = [[.92, .07], [.95, .05], [.98, .035], [1.02, .05], [1.06, .12], [1.12, .15], [1.15, .17], [1.17, .165]];
    x.beginPath(); prof.forEach(([z, w], i) => { const p = at(mx - w, Z0 + z); i ? x.lineTo(...p) : x.moveTo(...p); });
    for (let i = prof.length - 1; i >= 0; i--) x.lineTo(...at(mx + prof[i][1], Z0 + prof[i][0]));
    x.closePath(); x.fillStyle = shade(mx - .17, mx + .17, [210, 200, 180]); x.fill();
    crown(P, mx, Z0 + 1.23, .19, .075, GREENS.box, r, { clumps: 12, leaf: .035 });
    blooms(P, mx, Z0 + 1.27, .17, .06, [[204, 36, 36], [228, 64, 46], [184, 22, 40]], 20, .022, r);
  }
  // (weather on the stone: lichen, a little moss at the foot)
  x.save(); x.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 700; i++) { const mx = -4.6 + r() * 9.2, mz = Z0 + r() ** 2 * .9, [a, b] = at(mx, mz); x.fillStyle = r() < .6 ? `rgba(90,96,52,${.08 + r() * .2})` : `rgba(250,240,200,${.1 + r() * .2})`; x.beginPath(); x.ellipse(a, b, (.006 + r() * .025) * ppm, (.004 + r() * .012) * ppm, 0, 0, 7); x.fill(); }
  x.restore();
  return P;
}
// a climbing wisteria and rose grown round the window outside, hanging into its upper corners
function paintEaves() {
  const P = plane(-.95, .95, .2, 1.5, 1536), { x, at, ppm } = P, r = rand(47);
  const strand = (mx, mz, len, lean, lilac) => {
    const pts = [];
    for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push([mx + Math.sin(t * 2.4 + mx * 7) * .03 + lean * t, mz - len * t]); }
    x.strokeStyle = 'rgba(66,52,34,.9)'; x.lineWidth = .006 * ppm; x.beginPath(); pts.forEach((p, i) => { const q = at(...p); i ? x.lineTo(...q) : x.moveTo(...q); }); x.stroke();
    for (const [px, pz] of pts) {
      for (let k = 0; k < 5; k++) { const [a, b] = at(px + (r() - .5) * .07, pz + (r() - .5) * .05), s = (.012 + r() * .02) * ppm; x.fillStyle = rgb(tone(GREENS.willow, .2 + r() * .75), .95); x.beginPath(); x.ellipse(a, b, s, s * .45, r() * 3.14, 0, 7); x.fill(); }
    }
    if (lilac) {
      const [tx, tz] = pts[pts.length - 1];
      for (let k = 0; k < 60; k++) { const t = r(), [a, b] = at(tx + (r() - .5) * .06 * (1 - t), tz - t * .13), s = (.006 + r() * .008) * ppm * (1 - t * .5); x.fillStyle = rgb(lerp([128, 104, 170], [208, 192, 226], r()), .95); x.beginPath(); x.arc(a, b, s, 0, 7); x.fill(); }
    }
  };
  // (the stems along the head of the window, thick in the corners)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 28; i++) {
      const mx = s * (.34 + r() * .58), edge = (Math.abs(mx) - .34) / .58;
      strand(mx, 1.47 - r() * .08, .08 + edge * edge * (s < 0 ? .52 : .38) * (0.4 + r() * .8), -s * r() * .05, r() < .4);
    }
    crown(P, s * .78, 1.38, .24, .11, GREENS.willow, r, { clumps: 24, leaf: .03, airy: 1 });
  }
  for (let i = 0; i < 10; i++) strand(-.34 + r() * .68, 1.5, .03 + r() * .06, (r() - .5) * .04, false);
  blooms(P, -.82, .6, .09, .2, [[214, 96, 110], [236, 186, 188]], 16, .016, r);
  return P;
}
// value noise to grow the clouds and hills from (256 cells either way, repeating)
function noiseTex() {
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), im = x.createImageData(n, n), r = rand(1234);
  for (let i = 0; i < n * n * 4; i++) im.data[i] = i % 4 === 3 ? 255 : r() * 256;
  x.putImageData(im, 0, 0);
  const t = new THREE.Texture(c);
  t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------ the pane
const VS = `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = `
precision highp float;
uniform vec3 camPos, org;
uniform float unitM, phase, time;
uniform sampler2D tNoise, tFar, tMid, tNear, tBal, tEaves;
uniform vec4 bFar, bMid, bNear, bBal, bEaves;       // (each plane's picture: x0 x1 z0 z1, metres)
varying vec3 vW;
const float ZG = -1.05, ZT = -0.8;                   // (the lawn, the terrace)
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture2D(tNoise, (i + f + 0.5) / 256.0).r; }
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.1, 3.7); a *= 0.5; } return v; }
vec3 along3(vec3 n, vec3 d, vec3 y) { return phase < 0.5 ? mix(n, d, phase * 2.0) : mix(d, y, phase * 2.0 - 1.0); }
float night_() { return 1.0 - smoothstep(0.08, 0.42, phase); }
// the land's light: by day full, at dusk warm and lower, by night the moon's blue
vec3 land() { return along3(vec3(0.085, 0.125, 0.235), vec3(0.86, 0.6, 0.47), vec3(1.0, 0.99, 0.96)); }
vec3 haze() { return along3(vec3(0.045, 0.065, 0.13), vec3(0.78, 0.52, 0.44), vec3(0.72, 0.81, 0.9)); }
vec3 sunDir() { return normalize(phase < 0.25 ? vec3(0.17, 1.0, 0.162) : phase < 0.75 ? vec3(0.24, 1.0, 0.035) : vec3(-0.9, 0.55, 0.75)); }
vec3 sky(vec3 rd) {
  float el = max(rd.z, 0.0), nt = night_();
  vec3 hor = along3(vec3(0.075, 0.105, 0.2), vec3(1.0, 0.66, 0.4), vec3(0.83, 0.89, 0.94));
  vec3 mid_ = along3(vec3(0.03, 0.05, 0.125), vec3(0.66, 0.46, 0.55), vec3(0.55, 0.73, 0.92));
  vec3 zen = along3(vec3(0.012, 0.02, 0.065), vec3(0.2, 0.24, 0.48), vec3(0.26, 0.46, 0.79));
  vec3 c = mix(hor, mid_, smoothstep(0.0, 0.13, el));
  c = mix(c, zen, smoothstep(0.09, 0.6, el));
  vec3 s = sunDir();
  float d = max(dot(rd, s), 0.0);
  // (the sun's glow, low at dusk; by day it is out of sight above)
  c += along3(vec3(0.0), vec3(0.55, 0.3, 0.1), vec3(0.1, 0.09, 0.05)) * pow(d, phase < 0.75 ? 24.0 : 6.0);
  c += (1.0 - nt) * vec3(1.0, 0.5, 0.15) * pow(d, 400.0) * (1.0 - smoothstep(0.6, 0.9, phase));
  if (phase > 0.25 && phase < 0.75) c = mix(c, vec3(1.0, 0.86, 0.62), (1.0 - smoothstep(0.019, 0.0215, distance(rd, s))) * (1.0 - abs(phase - 0.5) * 4.0));
  // the clouds: a sheet of them high up, drifting; each lit on its side toward the sun
  vec2 uv = rd.xy / (el + 0.11) * 0.62 + vec2(time * 0.0032, time * 0.0009);
  float f = fbm(uv * 1.7 + 4.0), g = fbm(uv * 6.3 + 1.0);
  float cov = smoothstep(0.5, 0.74, f * 0.8 + g * 0.22) * smoothstep(0.01, 0.1, rd.z);
  vec2 su = normalize(s.xy + vec2(1e-3)) * 0.09;
  float f2 = fbm((uv + su) * 1.7 + 4.0);
  float lit = clamp(0.62 + (f - f2) * 4.2 + (g - 0.5) * 0.5, 0.0, 1.0);
  vec3 bright = along3(vec3(0.15, 0.18, 0.27), vec3(1.0, 0.72, 0.52), vec3(1.0, 0.995, 0.985));
  vec3 shade = along3(vec3(0.045, 0.058, 0.115), vec3(0.5, 0.36, 0.48), vec3(0.67, 0.73, 0.83));
  vec3 cloud = mix(shade, bright, lit);
  if (nt > 0.0) {
    // stars, twinkling a little
    vec2 a = vec2(atan(rd.x, rd.y), asin(clamp(rd.z, -1.0, 1.0))) * 190.0;
    vec2 cell = floor(a), q = fract(a) - 0.5;
    float h = hash(cell);
    if (h > 0.986) {
      vec2 j = vec2(hash(cell + 7.0), hash(cell + 13.0)) - 0.5;
      float tw = 0.75 + 0.25 * sin(time * (1.2 + 2.0 * hash(cell + 3.0)) + h * 400.0);
      c += nt * vec3(0.9, 0.93, 1.0) * (1.0 - smoothstep(0.02, 0.17, length(q - j * 0.5))) * (h - 0.986) * 70.0 * tw * smoothstep(0.02, 0.12, rd.z) * (1.0 - cov);
    }
    // the moon, its seas, a halo about it
    vec3 m = sunDir();
    float md = distance(rd, m);
    vec3 side = normalize(cross(m, vec3(0.0, 0.0, 1.0))), up = cross(side, m);
    vec2 mq = vec2(dot(rd - m, side), dot(rd - m, up)) / 0.021;
    float disc = 1.0 - smoothstep(0.94, 1.02, length(mq));
    vec3 moon = vec3(0.95, 0.94, 0.88) * (0.8 + 0.28 * smoothstep(0.35, 0.65, fbm(mq * 2.3 + 11.0))) * (1.0 - 0.22 * dot(mq, mq));
    c = mix(c, moon, disc * nt);
    c += nt * vec3(0.16, 0.2, 0.3) * exp(-md * 14.0);
  }
  c = mix(c, cloud, cov * 0.94);
  return c;
}
// the hills and woods on the skyline, and the church's country behind them
vec4 hills(vec3 rd) {
  float el = rd.z / max(length(rd.xy), 1e-3), az = atan(rd.x, rd.y);
  float h1 = 0.026 + 0.034 * noise(vec2(az * 4.6 + 1.3, 0.5)) + 0.007 * noise(vec2(az * 27.0, 2.5));
  float h2 = 0.006 + 0.026 * noise(vec2(az * 8.0 + 7.7, 4.5)) + 0.006 * noise(vec2(az * 44.0, 6.5)) + 0.003 * noise(vec2(az * 150.0, 8.5));
  if (el < h2) {
    float m = fbm(vec2(az * 90.0, el * 600.0));
    vec3 c = mix(vec3(0.27, 0.38, 0.29), vec3(0.46, 0.57, 0.33), smoothstep(0.35, 0.65, m)) * land();
    return vec4(mix(c, haze(), 0.34), 1.0);
  }
  if (el < h1) {
    vec3 c = mix(vec3(0.42, 0.55, 0.6), vec3(0.52, 0.65, 0.66), noise(vec2(az * 30.0, el * 300.0))) * land();
    return vec4(mix(c, haze(), 0.55 + 0.25 * (1.0 - el / max(h1, 1e-3))), 1.0);
  }
  return vec4(0.0);
}
// a grain of f to the metre, faded out as a pixel's reach along the ground (fp, metres) passes it:
// seen at a grazing angle, finer than the rows it would only stripe them
float grain_(float f, float fp) { return clamp(1.25 - fp * f, 0.0, 1.0); }
// the lawn, mown in stripes, the gravel walk winding off, beds along it, the trees' shadows
vec3 ground(vec3 p, float fp) {
  float y = p.y;
  float stripe = smoothstep(-0.08, 0.08, sin(p.x * 3.3 + sin(y * 0.11) * 1.2));
  vec3 grass = mix(vec3(0.27, 0.43, 0.13), vec3(0.36, 0.53, 0.17), stripe * 0.75);
  grass *= 1.0 + (noise(p.xy * 2.3) - 0.5) * 0.24 * grain_(2.3, fp);
  grass *= 1.0 + (noise(p.xy * 17.0) - 0.5) * 0.4 * grain_(17.0, fp) + (noise(p.xy * 61.0) - 0.5) * 0.3 * grain_(61.0, fp);
  grass = mix(grass, vec3(0.5, 0.58, 0.22), smoothstep(0.6, 0.8, noise(p.xy * 0.35)) * 0.35 * grain_(0.35, fp));
  float cx = 0.55 * sin(y * 0.13 + 0.6) - 0.15 + max(0.0, y - 18.0) * 0.05;
  float dx = abs(p.x - cx), w = 0.62 + 0.06 * mix(0.5, noise(p.xy * 3.0), grain_(3.0, fp));
  vec3 gravel = vec3(0.74, 0.65, 0.5) * (0.99 + 0.34 * (noise(p.xy * 29.0) - 0.5) * grain_(29.0, fp) + 0.1 * (noise(p.xy * 4.0) - 0.5) * grain_(4.0, fp));
  float soft = 0.025 + fp * 0.07;
  vec3 c = mix(gravel, grass, smoothstep(w - soft, w + soft, dx));
  c = mix(c, c * 0.62, (1.0 - smoothstep(0.0, 0.1 + soft, abs(dx - w - 0.05))) * 0.8 * grain_(1.5, fp * 0.5));
  float bed = smoothstep(w + 0.1, w + 0.2, dx) * (1.0 - smoothstep(w + 0.55, w + 0.7, dx)) * (1.0 - smoothstep(17.0, 20.0, y));
  if (bed > 0.0) {
    vec2 q = p.xy * 14.0;
    float h = hash(floor(q));
    vec3 fl = h > 0.8 ? vec3(0.82, 0.22, 0.3) : h > 0.68 ? vec3(0.92, 0.86, 0.78) : h > 0.56 ? vec3(0.52, 0.42, 0.74) : vec3(0.16, 0.28, 0.09) * (0.7 + h);
    vec3 dot_ = mix(vec3(0.2, 0.3, 0.1), fl, smoothstep(0.5, 0.2, length(fract(q) - 0.5)));
    c = mix(c, mix(vec3(0.3, 0.32, 0.18), dot_, grain_(9.0, fp)), bed * 0.9);
  }
  // (the oak's and the lime's shadows, the sun high at the left; the hedge's, close under it)
  float sh = (1.0 - smoothstep(0.7, 1.25, length((p.xy - vec2(-6.2, 23.4)) / vec2(4.6, 3.4)) + (noise(p.xy * 1.7) - 0.5) * 0.6));
  sh = max(sh, 1.0 - smoothstep(0.7, 1.25, length((p.xy - vec2(13.2, 23.8)) / vec2(3.6, 2.6)) + (noise(p.xy * 1.9) - 0.5) * 0.6));
  sh = max(sh, (1.0 - smoothstep(0.0, 0.5, abs(y - 25.7) - 0.2)) * smoothstep(2.9, 3.4, abs(p.x)) * 0.6);
  c *= 1.0 - 0.45 * sh * smoothstep(0.25, 0.75, phase);
  vec2 dl = p.xy - vec2(1.3, 26.0);                  // (the lamp's pool of light at night)
  return c * land() + c * vec3(0.5, 0.31, 0.13) * night_() * exp(-dot(dl, dl) / 5.0);
}
vec3 terrace(vec3 p) {
  vec2 q = p.xy / vec2(0.62, 0.62) + vec2(step(0.5, fract(p.y / 1.24)) * 0.5, 0.0);
  vec2 f = fract(q), e = min(f, 1.0 - f);
  float joint = 1.0 - smoothstep(0.006, 0.02, min(e.x, e.y));
  vec3 c = vec3(0.7, 0.66, 0.58) * (0.86 + 0.22 * hash(floor(q)) + 0.14 * noise(p.xy * 23.0));
  c = mix(c, vec3(0.34, 0.34, 0.24), joint * 0.8);
  c *= 1.0 - 0.35 * smoothstep(3.7, 4.2, p.y);          // (in the balustrade's shade)
  return c * land();
}
// a plane at y = Y with its picture; swaying: its upper leaves moved by the breeze. Its mip level from
// the line of sight's own slopes (dq per pixel, L metres on): left to the picture's edges, whole rows
// at them took a coarser one and showed as lines
vec4 layer(sampler2D tx, vec4 b, vec3 ro, vec3 rd, float t, float sway, float far_, vec4 dq) {
  vec3 p = ro + rd * t;
  float L = rd.y * t;
  float s = sway * max(0.0, p.z - b.z) * (sin(time * 1.15 + p.x * 1.9 + p.z * 2.3) + 0.5 * sin(time * 2.3 + p.x * 4.1));
  vec2 size = vec2(b.y - b.x, -(b.w - b.z));
  vec2 uv = vec2((p.x + s - b.x) / size.x, 1.0 - (p.z - b.z) / (b.w - b.z));
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
  vec4 c = textureGrad(tx, uv, dq.xy * L / size, dq.zw * L / size);
  c.rgb *= land();
  c.rgb = mix(c.rgb, haze() * c.a, far_);
  return c;
}
void main() {
  vec3 ro = (camPos - org) / unitM, rd = normalize((vW - org) / unitM - ro);
  // (how the line of sight turns from pixel to pixel: its angle, and its slopes across the planes)
  vec2 q = rd.xz / max(rd.y, 0.02);
  vec4 dq = vec4(dFdx(q), dFdy(q));
  float pa = length(dFdx(rd));
  float tg_ = rd.z < 0.0 ? (ZG - ro.z) / rd.z : 1e9;
  float fp = tg_ * pa / sqrt(max(-rd.z, 0.003));    // (a pixel's reach on the lawn: long away from the eye, short across)
  vec4 acc = vec4(0.0);
  if (rd.y > 0.02) {
    float tt = rd.z < 0.0 ? (ZT - ro.z) / rd.z : 1e9;
    if (tt < 1e8) { float y = ro.y + rd.y * tt; if (y > 4.2 || y < 1.35) tt = 1e9; }
    float tg = rd.z < 0.0 ? (ZG - ro.z) / rd.z : 1e9;
    float planes[5]; planes[0] = 1.75; planes[1] = 4.2; planes[2] = 11.0; planes[3] = 26.0; planes[4] = 70.0;
    bool closed = false;
    float thru[5]; for (int i = 0; i < 5; i++) thru[i] = 0.0;      // (what shows through to each plane)
    for (int i = 0; i < 5; i++) {
      float t = (planes[i] - ro.y) / rd.y;
      if (t <= 0.0) continue;
      if (tt < t) { acc.rgb += (1.0 - acc.a) * terrace(ro + rd * tt); acc.a = 1.0; closed = true; break; }
      if (tg < t) { acc.rgb += (1.0 - acc.a) * mix(ground(ro + rd * tg, fp), haze(), 1.0 - exp(-tg / 260.0)); acc.a = 1.0; closed = true; break; }
      vec4 c = i == 0 ? layer(tEaves, bEaves, ro, rd, t, 0.006, 0.0, dq) : i == 1 ? layer(tBal, bBal, ro, rd, t, 0.0, 0.0, dq)
        : i == 2 ? layer(tNear, bNear, ro, rd, t, 0.004, 0.02, dq) : i == 3 ? layer(tMid, bMid, ro, rd, t, 0.0022, 0.1, dq) : layer(tFar, bFar, ro, rd, t, 0.0, 0.34, dq);
      thru[i] = 1.0 - acc.a;
      acc += (1.0 - acc.a) * c;
      if (acc.a > 0.995) { closed = true; break; }
    }
    if (!closed) {
      vec3 back;
      if (tg < 320.0) back = mix(ground(ro + rd * tg, fp), haze(), 1.0 - exp(-tg / 260.0));
      else { back = sky(rd); vec4 h = hills(rd); back = mix(back, h.rgb, h.a); }
      acc.rgb += (1.0 - acc.a) * back; acc.a = 1.0;
    }
    // (the farm's windows lit across the valley, the garden's lamp; each hidden by what is before it)
    float nt = night_();
    if (nt > 0.0) {
      float tf = (70.0 - ro.y) / rd.y; vec3 pf = ro + rd * tf;
      vec2 dw = max(abs(pf.xz - vec2(-13.6, 2.0)) - vec2(0.3, 0.45), 0.0), dw2 = max(abs(pf.xz - vec2(-10.8, 2.0)) - vec2(0.3, 0.45), 0.0);
      float lw = (1.0 - step(0.001, dw.x + dw.y)) * 0.88 + (1.0 - step(0.001, dw2.x + dw2.y)) * 0.62;
      float bars = max(1.0 - smoothstep(0.02, 0.07, abs(pf.z - 2.05)), 1.0 - smoothstep(0.02, 0.07, min(abs(pf.x + 13.6), abs(pf.x + 10.8))));
      lw *= 1.0 - 0.55 * bars;
      float gw = exp(-length(pf.xz - vec2(-12.6, 2.0)) * 1.4) * 0.35;
      float vis = (rd.z > (ZG - ro.z) / 70.0 ? 1.0 : 0.0) * thru[4];
      acc.rgb = mix(acc.rgb, vec3(0.96, 0.66, 0.3), clamp(lw, 0.0, 1.0) * nt * vis);
      acc.rgb += vec3(0.9, 0.55, 0.2) * gw * nt * vis;
      vec3 lamp = vec3(1.3, 26.0, 1.1) - ro;
      float tl = dot(lamp, rd), d2 = dot(lamp, lamp) - tl * tl;
      float flick = 0.92 + 0.08 * sin(time * 9.0) * sin(time * 5.3);
      acc.rgb += nt * flick * thru[3] * (vec3(1.0, 0.72, 0.34) * exp(-d2 / 0.008) * 1.1 + vec3(0.55, 0.33, 0.12) * exp(-d2 / 0.22) * 0.5);
    }
  } else acc = vec4(haze() * 0.6, 1.0);
  float n = hash(gl_FragCoord.xy) - 0.5;
  gl_FragColor = vec4(acc.rgb + n / 255.0, 1.0);
}`;

// ------------------------------------------------------------------ a photograph in the window
let view = null;
const RAW = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };   // (numbers, not colours)
async function loadView() {
  try {
    const r = await fetch('assets/view/view.json', { cache: 'no-cache' });
    if (!r.ok) return null;
    const meta = await r.json();
    const bitmap = async (name, o) => {
      const f = await fetch(`assets/view/${name}?v=${meta.made || 0}`);
      if (!f.ok) throw new Error(name);
      return createImageBitmap(await f.blob(), o);
    };
    const [photo, depth] = await Promise.all([bitmap(meta.photo), bitmap(meta.depth, RAW)]);
    const [ground, plan, form, woods, sides, sidesSky] = await Promise.all([[meta.ground], [meta.plan], [meta.form, RAW], [meta.woods], [meta.sides], [meta.sidesSky]].map(([n, o]) => (n ? bitmap(n, o).catch(() => null) : null)));
    meta.aspect ||= photo.width / photo.height;          // (the photograph itself is let go of)
    view = { meta, photo, depth, ground: ground && plan && form && woods && sides && sidesSky ? ground : null, plan, form, woods, sides, sidesSky };
  } catch (e) { console.warn('window view', e); }
  return view;
}
// (looked for once, as the page comes up: the study waits for it)
// (not by the pages' photographer, faces.py: it has no study)
export const viewReady = /[?&]face=/.test(location.search) ? Promise.resolve(null) : loadView();

const LIGHTS = 24;
// What the field glass on the balcony shows more of: the photograph as it was taken, twice and a third as fine as the window needs it,
// kept as how much lighter or darker each point is than there (tools/study_assets/build_view_fine.py). Got as one steps out on to
// the balcony, let go of as one goes in again (twenty megabytes on the card)
const PLAIN = (() => { const t = new THREE.DataTexture(new Uint8Array([127]), 1, 1, THREE.RedFormat); t.needsUpdate = true; return t; })();
let fine = null;
function fineTex(on, to) {
  if (!view?.meta.fine) return;
  if (!on) { if (fine) { fine.off = true; fine.tex?.dispose(); fine = null; } to(PLAIN); return; }
  if (fine) { if (fine.tex) to(fine.tex); else fine.to.push(to); return; }
  const f = fine = { tex: null, to: [to] };
  fetch(`assets/view/fine.jpg?v=${view.meta.made || 0}`).then((r) => { if (!r.ok) throw new Error('fine.jpg'); return r.blob(); }).then((b) => createImageBitmap(b, RAW)).then((img) => {
    if (f.off) { img.close(); return; }
    const t = f.tex = new THREE.Texture(img); t.format = THREE.RedFormat; t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter;
    t.colorSpace = THREE.NoColorSpace; t.onUpdate = () => { t.onUpdate = null; img.close(); }; t.needsUpdate = true;
    for (const g of f.to) g(t);
    document.dispatchEvent(new Event('parrotchange'));
  }).catch((e) => { console.warn('field glass', e); if (fine === f) fine = null; });
}

// The photograph is set up for the eye looking across the desk (eye0): its pixel at (u, v) lies in the
// direction x/y = (u - place.x) * place.z, z/y = (place.y - v) * place.w from there, at a depth along
// y of 1 / (qn * its nearness). From where the eye is now, each line of sight through the window is
// followed in toward the far, the place in the photo found where it first goes behind what stands
// there: along it that place moves evenly with the disparity 1/depth.
const PHOTO_FS = `
precision highp float;
uniform vec3 camPos, org, eye0;
uniform float unitM, phase, time, qn, aspect;
uniform sampler2D tPhoto, tDepth, tNoise, tLawn, tWalk, tPlan, tForm, tWoods, tSides, tSidesSky, tStars, tMoon, tFine;
uniform vec4 fineAt; uniform float fine;              // (through the field glass: what the photograph has finer, and where in it)
uniform float ground, round_, high;                  // (high: metres from the eye down to the garden)
uniform vec4 woodsAt;                                // (the woods either side: azimuth from, to, elevation from, to)
uniform vec4 planAt;                                 // (what the plan holds of it: x, y, wide, deep, metres from under the eye)
uniform vec4 place;
uniform vec4 lights[${LIGHTS}];
uniform float nLights;
uniform vec3 water;                                  // (the far shore's v, the near water's, any)
uniform vec2 moonAt; uniform vec4 foot; uniform float footAt, litK;
varying vec3 vW;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture2D(tNoise, (i + f + 0.5) / 256.0).r; }
float night_() { return 1.0 - smoothstep(0.08, 0.42, phase); }
// above the photo's top, its sky goes on: back and forth within its sky, never down into the land
// again (looked up through the window from low and close, as the crystals on the sill see it)
vec2 skyOn(vec2 u) {
  if (u.y >= 0.03) return u;
  float v = mod(0.03 - u.y, 0.36);
  return vec2(u.x, 0.03 + (v < 0.18 ? v : 0.36 - v));
}
vec3 duskLook(vec3 c, float L, vec2 uv, float skyK, float depth, float wet) {
  float el = place.y - uv.y;
  vec3 grad = mix(vec3(1.02, 0.69, 0.44), vec3(0.78, 0.63, 0.57), smoothstep(0.02, 0.17, el));
  grad = mix(grad, vec3(0.31, 0.4, 0.54), smoothstep(0.12, 0.45, el));
  float cloud = smoothstep(-0.14, 0.02, c.r - c.b);
  vec3 lit = mix(vec3(0.41, 0.36, 0.42), vec3(1.04, 0.76, 0.56), smoothstep(0.42, 0.9, L));
  vec3 sky = mix(grad * (0.72 + 0.4 * L), lit, cloud * 0.8);
  vec3 land = c * vec3(0.68, 0.52, 0.43) + vec3(0.016, 0.012, 0.018);
  float far = 1.0 - smoothstep(0.0, 0.06, depth);
  land = mix(land, vec3(0.36, 0.3, 0.34) * (0.62 + 0.9 * L), far * 0.42);
  land = mix(land, vec3(0.66, 0.47, 0.46) * (0.5 + 1.0 * L), wet * 0.6);
  return mix(land, sky, skyK);
}
// the stars where they stand at the hour (stars.js); at: along the horizon from the way the view looks, and up from it; px: a pixel's angle
vec3 starsAt(vec2 at, float px) {
  vec2 p = degrees(at) / ${CELL.toFixed(2)} + vec2(${(WIDE / 2).toFixed(1)}, 0.0), low = floor(p - 0.5);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 cell = low + vec2(i & 1, i >> 1);
    vec4 s = texelFetch(tStars, ivec2(cell), 0);
    if (s.b == 0.0) continue;
    vec2 d = radians((cell + s.rg - p) * ${CELL.toFixed(2)}) * vec2(cos(at.y), 1.0);
    float flux = pow(10.0, -0.4 * ((1.0 - s.b) * 7.97 - 4.0)) * (1.0 + 11.0 * fine);   // (one: the second magnitude, the Dipper's; more of its light through the field glass)
    float r = px * (0.8 + 0.36 * pow(flux, 0.33)), h = hash(cell);
    float tw = 1.0 + (0.1 + 0.3 * exp(-at.y * 7.0)) * sin(time * (1.4 + 2.6 * h) + h * 400.0);
    float k = min(1.6, 1.4 * pow(flux, 0.3)) * tw;
    sum += mix(vec3(0.8, 0.88, 1.0), vec3(1.0, 0.8, 0.58), smoothstep(-0.1, 1.7, s.a * 2.55 - 0.4)) * k * (exp(-dot(d, d) / (r * r)) + 0.05 * min(flux, 3.0) * exp(-length(d) / (r * 2.2)));
  }
  if (fine > 0.5) {                                    // (and those the bare eye does not see, no catalogue's)
    vec2 q = degrees(at) / 0.13, c = floor(q); float h = hash(c + 3.0);
    vec2 d = radians((c + 0.2 + 0.6 * vec2(hash(c + 11.0), hash(c + 29.0)) - q) * 0.13) * vec2(cos(at.y), 1.0);
    if (h > 0.8) sum += vec3(0.82, 0.88, 1.0) * (0.12 + 0.5 * pow((h - 0.8) * 5.0, 3.0)) * exp(-dot(d, d) / (px * px * 0.9));
  }
  return sum * smoothstep(0.015, 0.22, at.y);                                  // (drowned in the haze near the roofs)
}
vec3 nightLook(vec3 c, float L, vec2 uv, float skyK, float depth, float wet, vec2 up, float px) {
  float el = place.y - uv.y;
  vec3 sky = mix(vec3(0.15, 0.2, 0.33), vec3(0.035, 0.058, 0.135), smoothstep(0.0, 0.4, el));
  float cloud = smoothstep(-0.14, 0.02, c.r - c.b);
  sky = mix(sky, vec3(0.13, 0.17, 0.25) * (0.3 + 1.2 * L * L), cloud * 0.76);
  // (the moon, its seas, a halo about it; stars where the sky is clear)
  vec2 m = (uv - moonAt) * vec2(aspect, 1.0);
  float md = length(m), R = 0.0125;
  float disc = 1.0 - smoothstep(R * 0.93, R * 1.04, md);
  vec3 face = textureLod(tMoon, vec2(0.5) + vec2(m.x, -m.y) / (2.08 * R), log2(float(textureSize(tMoon, 0).x) * px / (2.08 * R * place.w))).rgb * vec3(1.0, 0.985, 0.93);
  sky += vec3(0.19, 0.23, 0.33) * exp(-md * 19.0) * (1.0 - 0.4 * cloud);
  sky = mix(sky, face, disc * (1.0 - 0.55 * cloud));
  if (ground > 0.5) {
    if (skyK > 0.0 && up.y > 0.0) sky += starsAt(up, px) * (1.0 - cloud) * (1.0 - disc);
    // (the town's own light on the air over it)
    sky += vec3(0.115, 0.07, 0.03) * exp(-max(up.y, 0.0) * 7.5) * (1.0 + 0.5 * cloud);
  } else {
    vec2 cell = floor(uv * vec2(aspect, 1.0) * 420.0), q = fract(uv * vec2(aspect, 1.0) * 420.0) - 0.5;
    float h = hash(cell);
    if (h > 0.9935) {
      vec2 j = vec2(hash(cell + 7.0), hash(cell + 13.0)) - 0.5;
      float tw = 0.78 + 0.22 * sin(time * (1.1 + 2.0 * hash(cell + 3.0)) + h * 400.0);
      sky += vec3(0.86, 0.9, 1.0) * (1.0 - smoothstep(0.05, 0.36, length(q - j * 0.5))) * (h - 0.9935) * 150.0 * tw * (1.0 - cloud) * smoothstep(0.015, 0.09, el);
    }
  }
  // (the eye grown used to the dark: the moonlight enough to make out the fells, the wood, the roof)
  vec3 land = vec3(ground > 0.5 ? pow(L, 0.78) : L) * vec3(0.12, 0.18, 0.3) + c * 0.045 + vec3(0.004, 0.008, 0.018);
  float far = 1.0 - smoothstep(0.0, 0.06, depth);
  land = mix(land, vec3(0.056, 0.09, 0.17) * (0.7 + 0.7 * L), far * 0.55);
  // (the water takes the sky's light, and the moon's along a broken path)
  land = mix(land, vec3(0.12, 0.17, 0.29) * (0.65 + 0.9 * L), wet * 0.75);
  float glade = exp(-pow((uv.x - moonAt.x) * aspect / (0.018 + (uv.y - water.x) * 0.45), 2.0));
  glade *= smoothstep(0.42, 0.92, noise(vec2(uv.x * 260.0, uv.y * 1500.0 + time * 0.9)));
  land += vec3(0.32, 0.37, 0.47) * glade * wet;
  return mix(land, sky, skyK);
}
// The view goes on living: the clouds drift (their picture carried along with the wind in two turns, each
// fading as the other comes in; still by the skyline, where they would drag the fells along), their shadows
// pass over the fells and the lake, the water is never still, and the leaves near by stir
vec2 airAt(vec2 uv, vec2 info, out float cloudK) {
  const vec2 wind = vec2(0.03, -0.004);
  float clear = info.g * textureLod(tDepth, skyOn(uv + wind * 0.5), 0.0).g * textureLod(tDepth, skyOn(uv - wind * 0.5), 0.0).g * textureLod(tDepth, skyOn(uv + vec2(0.0, 0.03)), 0.0).g;
  cloudK = clear;
  return wind * clear;
}
vec2 stir(vec2 uv, vec2 info, vec3 c) {
  float land = 1.0 - info.g, lake = land * (1.0 - smoothstep(0.1, 0.16, info.r)) * smoothstep(water.x + 0.001, water.x + 0.006, uv.y) * (1.0 - smoothstep(water.y, water.y + 0.02, uv.y)) * smoothstep(-0.045, 0.015, c.b - c.g);
  float leaf = land * smoothstep(0.08, 0.2, info.r) * smoothstep(0.0, 0.05, c.g - 1.02 * c.r) * smoothstep(0.03, 0.09, c.g - c.b);
  float gust = 0.35 + 0.65 * noise(vec2(uv.x * 5.0 - time * 0.22, time * 0.09 + 5.0));
  vec2 w = vec2(noise(vec2(uv.x * 190.0 + time * 0.5, uv.y * 900.0 - time * 1.1)), noise(vec2(uv.x * 240.0 - time * 0.4, uv.y * 700.0 + time * 0.9))) - 0.5;
  vec2 l = vec2(noise(uv * 95.0 + vec2(time * 0.9, 0.0)), noise(uv * 95.0 + vec2(31.0, time * 0.8))) - 0.5;
  return w * vec2(0.0045, 0.0022) * lake + l * vec2(0.0034, 0.0018) * gust * leaf;
}
float cloudShade(vec2 uv, float land, float depth) {
  vec2 q = vec2(uv.x * 4.2 - time * 0.011, uv.y * 13.0 - time * 0.004);
  float n = 0.62 * noise(q) + 0.38 * noise(q * 2.3 + 9.0);
  return mix(1.0, mix(0.72, 1.1, smoothstep(0.36, 0.62, n)), land * (1.0 - 0.65 * smoothstep(0.1, 0.35, depth)));
}
// lamps in windows across the water, and what of each lies trembling on it
vec3 lamps(vec2 uv, float wet, float skyK) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${LIGHTS}; i++) {
    if (float(i) >= nLights) break;
    vec4 l = lights[i];
    vec3 hue = mix(vec3(1.0, 0.84, 0.58), vec3(1.0, 0.6, 0.22), l.w);
    vec2 d = (uv - l.xy) * vec2(aspect, 1.0);
    float r = length(d) / (0.0019 * l.z);
    sum += hue * (exp(-r * r) * 1.35 + exp(-r * 0.7) * 0.2) * (1.0 - skyK);
    float len = (water.x - l.y) * 1.7 + 0.028, t = (uv.y - water.x) / len;
    if (wet > 0.0 && t > 0.0 && t < 1.0) {
      float dx = d.x + (noise(vec2(uv.y * 900.0, time * 1.6 + float(i) * 3.1)) - 0.5) * 0.0045 * (0.35 + t);
      float bright = 0.35 + 0.65 * noise(vec2(uv.y * 1700.0 + time * 2.6, float(i) * 7.3));
      sum += hue * exp(-dx * dx / (0.0000034 * l.z)) * (1.0 - smoothstep(0.35, 1.0, t)) * bright * 0.7 * wet;
    }
  }
  return sum;
}
// The ground under the balcony is the place itself, seen from straight above and laid out under the eye: what is green of it (tPlan, a
// tenth of a metre to the pixel; it goes on under the gravel), and over that the gravel and the stone (tForm b: where they lie, r: how
// light; g: the pool), put together only here, their edge as sharp as the screen.
vec3 wetNight = vec3(0.0);                            // (what of the night sky lies in the pool)
vec3 below(vec3 from, vec2 lie, vec2 lx, vec2 ly, vec2 dir) {
  vec2 at = vec2((lie.x - planAt.x) / planAt.z, 1.0 - (lie.y - planAt.y) / planAt.w), px = vec2(1.0, -1.0) / planAt.zw;
  float fp = max(length(lx), length(ly)), near = smoothstep(0.12, 0.02, fp);
  vec3 form = textureGrad(tForm, at, lx * px, ly * px).rgb, c = textureGrad(tPlan, at, lx * px, ly * px).rgb;
  // (finer than it was seen from the air: the blades of the grass, the grains of the gravel)
  vec3 blade = textureGrad(tLawn, lie / 2.6, lx / 2.6, ly / 2.6).rgb / textureLod(tLawn, lie, 12.0).rgb;
  vec3 tuft = textureGrad(tLawn, lie.yx / 7.3 + 0.37, lx.yx / 7.3, ly.yx / 7.3).rgb / textureLod(tLawn, lie, 12.0).rgb;
  float grain = textureGrad(tWalk, lie / 1.8, lx / 1.8, ly / 1.8).g / textureLod(tWalk, lie, 12.0).g;
  float pool = smoothstep(0.4, 0.6, form.g);
  c *= mix(pow(blade * tuft, vec3(1.35)), vec3(1.0), pool);
  // (the turf does not end as if cut with a knife)
  float b = form.b + ((noise(lie * 11.0) - 0.5) * 0.1 + (noise(lie * 31.0) - 0.5) * 0.12) * near * (1.0 - pool), w = clamp(fp * 2.2, 0.05, 0.5);
  float walk = smoothstep(0.5 - w, 0.5 + w, b);
  if (pool > 0.0) {
    // (wind over the water: ripples, and in long patches more of them)
    float puff = smoothstep(0.35, 0.7, noise(lie * vec2(0.05, 0.11) + time * vec2(0.03, 0.017)));
    vec2 rip = (vec2(noise(lie * 1.6 + time * vec2(0.3, 0.12)), noise(lie * 1.6 + 17.0 - time * vec2(0.1, 0.27))) - 0.5) * 0.05
             + (vec2(noise(lie * 5.3 - time * 0.6), noise(lie * 5.3 + 9.0 + time * 0.5)) - 0.5) * 0.05 * smoothstep(0.25, 0.05, fp);
    rip *= 0.5 + puff;
    float down = from.z / length(vec3(lie - from.xy, from.z));                  // (how steeply it is looked into)
    float mirror = 0.08 + 0.92 * pow(1.0 - clamp(down + rip.y * 1.4, 0.0, 1.0), 2.0);
    // (the sky that lies in it: as high up as the water is looked down on)
    float el = atan(from.z, length(lie - from.xy)) + rip.y;
    vec2 up = vec2(place.x + (atan(dir.x, dir.y) + rip.x) * 0.6, mix(place.y - 0.06, 0.05, clamp(el / 1.45, 0.0, 1.0)));
    vec3 still = c * vec3(0.5, 0.68, 0.62) * (1.0 + 2.2 * rip.x);
    c = mix(c, mix(still, textureLod(tPhoto, up, 4.5).rgb * vec3(0.95, 1.0, 1.04), mirror), pool);
    if (phase < 0.5) {
      // (the moon, as far down in the water as it stands over it, broken into a path toward the eye)
      float side = atan(dir.x, dir.y) - atan((moonAt.x - place.x) * place.z), under = el - atan((place.y - moonAt.y) * place.w);
      float glade = exp(-pow(side / (0.035 + max(under, 0.0) * 0.32), 2.0)) * exp(-3.2 * abs(under)) * smoothstep(0.5, 0.86, noise(lie * vec2(1.1, 2.6) + vec2(0.0, time * 0.8)) * 0.6 + noise(lie * vec2(3.1, 6.3) - time * 0.7) * 0.4);
      wetNight = pool * (vec3(0.045, 0.07, 0.14) * mirror * 1.6 + vec3(0.62, 0.7, 0.82) * glade) * (1.0 - walk);
    }
  }
  // (the shade of the grass's edge and of the basin's rim on what lies beside it)
  c *= 1.0 - 0.2 * near * smoothstep(0.02, 0.45, b) * (1.0 - walk);
  c = mix(c, vec3(1.052, 1.013, 0.934) * form.r * mix(1.0, grain, 0.85), walk);
  return c * mix(0.6, 1.0, smoothstep(4.0, 9.0, lie.y));                          // (the house's own shade)
}
void main() {
  vec3 ro = (camPos - org) / unitM, rd = (vW - org) / unitM - ro;
  float a = rd.x / rd.y, b = rd.z / rd.y;
  // (from far back in the room the view drawn a good part toward how it stands from the desk: a window's worth of
  // it seen from there would be one wing of the palace and no sky)
  {
    vec3 set = ro + rd * ((eye0.y + 1.0 / qn - ro.y) / rd.y) - eye0;
    float back = 0.62 * smoothstep(0.35, 2.4, length(ro - eye0)) * smoothstep(0.0, -0.3, ro.y - eye0.y);
    a = mix(a, set.x / set.y, back); b = mix(b, set.z / set.y, back);
  }
  vec3 look = normalize(vec3(a, 1.0, b));
  vec2 up = vec2(atan(a), asin(look.z));
  float px = 0.5 * (length(dFdx(look)) + length(dFdy(look)));
  // (the ground nearer than the photograph's foot: where the line of sight meets it, metres)
  float up_ = high + ro.z - eye0.z;
  vec2 lie = ro.xy + vec2(a, 1.0) * (up_ / max(-b, 0.02)), way = vec2(a, 1.0);
  vec2 lieX = dFdx(lie), lieY = dFdy(lie);
  // (the woods either side stand 65 m off and more: a picture of them all round, moved by what the eye has moved)
  vec3 to = ro + normalize(vec3(a, 1.0, b)) * 85.0 - vec3(0.0, 0.0, eye0.z);
  vec2 treeAt = vec2((atan(abs(to.x), to.y) - woodsAt.x) / (woodsAt.y - woodsAt.x), (woodsAt.w - atan(to.z, length(to.xy))) / (woodsAt.w - woodsAt.z));
  vec2 treeX = dFdx(treeAt), treeY = dFdy(treeAt);
  // (past its sides, looked round to from the balcony, a round horizon instead of a flat picture's)
  float far = -1.0;
  vec2 fx = dFdx(vec2(atan(a) / round_ * 0.5, b)), fy = dFdy(vec2(atan(a) / round_ * 0.5, b));
  float az = atan(a), edge = atan((a > 0.0 ? 1.0 - place.x : place.x) * place.z), over = abs(az) - edge;
  if (ground > 0.5 && over > 0.0) {
    float ce = cos(edge);
    b *= cos(az) / ce;
    // (a picture of its own there, going outward from either edge: sides.jpg, the left side first)
    far = min(over / round_, 0.998) * 0.5 + (a > 0.0 ? 0.5 : 0.0);
    a = (a > 0.0 ? 0.999 - place.x : 0.001 - place.x) * place.z;
  }
  vec2 ax = dFdx(vec2(a, b)), ay = dFdy(vec2(a, b));
  if (far >= 0.0) { ax = clamp(ax, vec2(-0.004), vec2(0.004)); ay = clamp(ay, vec2(-0.004), vec2(0.004)); }
  // (how far the eye is from where the photo was set up for: small movements of the head counted
  // more than they are, far ones less and less, so that seen from across the room it is still a view)
  const vec3 reach = vec3(0.3, 0.45, 0.18);
  vec3 off = reach * tanh((ro - eye0) * 2.4 / reach);
  float kx = off.x - a * off.y, kz = off.z - b * off.y;
  vec2 u0 = vec2(place.x + a / place.z, place.y - b / place.w), du = vec2(kx / place.z, -kz / place.w);
  // (no further than a photograph can be parted: as the head moves at the desk, as much as that;
  // looked at from far round, more drew the garden out in waves)
  float shift = length(du) * qn;
  if (shift > 0.04) du *= 0.04 / shift;
  // (past its edges all of it far off: moved by its last column's depth, whole rows of the town jumped where that column's trees began)
  if (far >= 0.0) du *= 1.0 - smoothstep(0.0, 0.08, fract(far * 2.0));
  du *= 1.0 - fine;                                    // (held to the eye, the head still)
  float q = 0.0;
  if (dot(du * du, vec2(1.0)) * qn * qn > 1e-8) {
    const int N = 28;
    float lastQ = qn, lastD = texture2D(tDepth, skyOn(u0 + du * qn)).r * qn - qn;
    bool found = lastD >= 0.0;
    q = found ? qn : 0.0;
    for (int i = 1; i <= N && !found; i++) {
      float qi = qn * (1.0 - float(i) / float(N));
      float d = textureLod(tDepth, skyOn(u0 + du * qi), 0.0).r * qn - qi;
      // (gone behind: from in front of what stands there; not past the back of something much nearer)
      if (d >= 0.0 && d < 0.14 * qn) {
        q = lastD < 0.0 ? mix(lastQ, qi, lastD / (lastD - d)) : qi;
        found = true;
      }
      lastQ = qi; lastD = d;
    }
  }
  vec2 uv = skyOn(u0 + du * q);
  float squeeze = 1.0 - q * off.y;
  vec2 gx = vec2(ax.x / place.z, -ax.y / place.w) * squeeze, gy = vec2(ay.x / place.z, -ay.y / place.w) * squeeze;
  vec3 c = textureGrad(tPhoto, uv, gx, gy).rgb;
  vec2 seen = uv;
  {
    vec2 at = textureLod(tDepth, uv, 0.0).rg;
    if (at.g > 0.5) {
      float still;
      vec2 go = airAt(uv, at, still);
      if (still > 0.02) {
        float p1 = fract(time / 90.0), p2 = fract(time / 90.0 + 0.5);
        c = mix(textureGrad(tPhoto, skyOn(uv - go * (p1 - 0.5)), gx, gy).rgb, textureGrad(tPhoto, skyOn(uv - go * (p2 - 0.5)), gx, gy).rgb, smoothstep(0.0, 1.0, abs(2.0 * p1 - 1.0)));
      }
    } else {
      vec2 d = stir(uv, at, c);
      if (dot(d, d) > 1e-9) { seen = uv + d; c = textureGrad(tPhoto, seen, gx, gy).rgb; }
      c *= cloudShade(uv, 1.0 - at.g, at.r);
    }
  }
  if (fine > 0.5 && far < 0.0) {
    vec2 at = (seen - fineAt.xy) / (fineAt.zw - fineAt.xy), in_ = smoothstep(vec2(0.0), vec2(0.012, 0.03), at) * smoothstep(vec2(0.0), vec2(0.012, 0.03), 1.0 - at);
    c *= mix(1.0, textureLod(tFine, at, 0.0).r * 2.008, in_.x * in_.y);
  }
  // (past its sides sky and fells go on mirrored, as none can tell; the land near by is taken from
  // the other side of the picture, crossed over at the edge: from far round, the bush at its right and
  // the tree over it stood beside themselves turned about)
  float beside = ground > 0.5 ? 0.0 : max(smoothstep(0.965, 1.0, uv.x), smoothstep(0.018, 0.0, uv.x)) * smoothstep(place.y - 0.15, place.y - 0.09, uv.y);
  vec2 other = vec2(uv.x > 0.5 ? uv.x - 0.78 : uv.x + 0.78, uv.y);
  if (beside > 0.0) c = mix(c, textureGrad(tPhoto, other, gx, gy).rgb, beside);
  // (looked down past the photo's foot, from close by the window: the clipped hedge at its foot goes
  // on, a clean piece of it laid over and over, two lays crossed in patches and bent a little so that
  // none can tell, darker as it goes down under the sill)
  // (its paths go on past the photograph's foot, over the grass there, to where they come under the trees)
  float on_ = 0.0;
  if (ground > 0.5 && uv.y > footAt - 0.036) {
    on_ = smoothstep(footAt - 0.006, footAt + 0.004, uv.y);
    if (on_ < 1.0 && far < 0.0) {
      vec2 px = vec2(1.0, -1.0) / planAt.zw;
      on_ = max(on_, smoothstep(0.35, 0.65, textureGrad(tForm, vec2((lie.x - planAt.x) / planAt.z, 1.0 - (lie.y - planAt.y) / planAt.w), lieX * px, lieY * px).b) * smoothstep(footAt - 0.036, footAt - 0.032, uv.y));
    }
  }
  if (on_ > 0.0) {
    vec3 near = below(vec3(ro.xy, up_), lie, lieX, lieY, way);
    c = mix(c, near, on_);
  } else if (ground < 0.5 && uv.y > footAt) {
    vec2 g = vec2(uv.x * aspect, uv.y);
    vec2 from = foot.xy, size = foot.zw;
    vec2 p = (uv + (vec2(noise(g * 23.0), noise(g * 31.0 + 17.0)) - 0.5) * 0.018 - from) / size * 0.5;
    vec3 h1 = textureGrad(tPhoto, from + abs(fract(p) * 2.0 - 1.0) * size, gx, gy).rgb;
    vec3 h2 = textureGrad(tPhoto, from + abs(fract(p + vec2(0.31, 0.23)) * 2.0 - 1.0) * size, gx, gy).rgb;
    vec3 hedge = mix(h1, h2, smoothstep(0.38, 0.62, noise(g * 17.0 + 5.0)));
    hedge *= (0.72 + 0.56 * noise(g * 7.0 + 3.0)) * mix(1.0, 0.55, smoothstep(1.05, 1.6, uv.y));
    c = mix(c, hedge, smoothstep(footAt, footAt + 0.05 * (1.0 - footAt) / 0.055, uv.y));
  }
  vec3 aside = vec3(0.0);
  if (far >= 0.0) {
    vec2 at = vec2(far, min(uv.y, 0.997));
    aside = textureLod(tSidesSky, at, 0.0).rgb;
    vec3 s = textureGrad(tSides, at, vec2(fx.x, fx.y / place.w), vec2(fy.x, fy.y / place.w)).rgb;
    s *= mix(1.0, cloudShade(vec2(uv.x + (far > 0.5 ? 1.0 : -1.0) * fract(far * 2.0) * 0.8, uv.y), 1.0, 0.1), 1.0 - aside.r);
    c = mix(s, c, smoothstep(footAt - 0.006, footAt + 0.004, uv.y));
  }
  float tree = 0.0;
  if (ground > 0.5 && treeAt.x > 0.0 && treeAt.x < 1.0 && treeAt.y > 0.0 && treeAt.y < 1.0) {
    vec2 half_ = vec2(1.0, 0.5), t = treeAt + (vec2(noise(treeAt * vec2(420.0, 140.0) + time * 0.7), noise(treeAt * vec2(420.0, 140.0) + 31.0 - time * 0.6)) - 0.5) * vec2(0.0007, 0.0016);
    vec4 leaves = textureGrad(tWoods, vec2(t.x, clamp(t.y, 0.002, 0.998) * 0.5 + (to.x > 0.0 ? 0.5 : 0.0)), treeX * half_, treeY * half_);
    tree = leaves.a * smoothstep(0.0, 0.05, treeAt.y) * smoothstep(0.0, 0.03, treeAt.x);
    // (the further of them as dark as the photograph's own woods behind)
    leaves.rgb *= mix(vec3(0.6, 0.64, 0.74), vec3(0.97, 0.94, 0.98), smoothstep(0.0, 0.42, treeAt.y));
    c = mix(c, leaves.rgb * cloudShade(vec2(treeAt.x + (to.x > 0.0 ? 1.0 : -1.0), 0.5 + treeAt.y * 0.4), 1.0, 0.1), tree);
  }
  vec3 info = textureLod(tDepth, beside > 0.5 ? other : vec2(uv.x, ground > 0.5 ? min(uv.y, 0.985) : uv.y), 0.0).rgb;
  if (far >= 0.0) {
    // (as far off as the photograph has the town by its edge, going over into what it has on the whole: taken as endlessly far, the haze of
    // dusk and night lay on the sides alone, and the picture's edge showed)
    float edgeD = textureLod(tDepth, vec2(far < 0.5 ? 0.004 : 0.996, uv.y), 0.0).r, own = uv.y < place.y ? max(0.014, 0.078 + (uv.y - place.y)) : 0.2;
    info = vec3(mix(min(edgeD, 0.3), own, smoothstep(0.0, 0.12, fract(far * 2.0))), aside.r, 0.0);
  }
  // (the ground at the foot of the house is near by, all of it: with the photograph's last row under it, a strip of the pond lay in the haze of the
  // town at dusk, beside where the picture ends)
  if (ground > 0.5) { info = mix(info, vec3(max(info.r, 0.3), 0.0, 0.0), on_); aside *= 1.0 - on_; }
  info = mix(info, vec3(0.25, 0.0, 0.0), tree);
  float depth = info.r, skyK = info.g;
  float L = dot(c, vec3(0.299, 0.587, 0.114));
  float wet = water.z * (1.0 - skyK) * smoothstep(-0.045, 0.015, c.b - c.g) * smoothstep(water.x - 0.004, water.x + 0.002, uv.y)
            * (1.0 - smoothstep(water.y, water.y + 0.025, uv.y)) * (1.0 - smoothstep(0.13, 0.2, depth));
  // (by day more light than the camera gave it, its highlights rounded off: from within a room the
  // window is the brightest thing in it)
  vec3 day = 1.0 - pow(1.0 - min(pow(max(c, 0.0), vec3(0.86)) * 1.03, vec3(1.0)), vec3(1.28));
  // (a view in full sun has light enough of its own: its gravel and stucco kept)
  if (litK > 0.0) day = mix(day, pow(max(c, 0.0), vec3(1.12)) * vec3(0.9, 0.895, 0.88), 0.85);
  vec3 col;
  if (phase >= 0.999) col = day;
  else {
    vec3 dusk = duskLook(c, L, uv, skyK, depth, wet);
    if (phase >= 0.5) col = mix(dusk, day, phase * 2.0 - 1.0);
    else col = mix(nightLook(c, L, uv, skyK, depth, wet, up, px), dusk, phase * 2.0);
    float lit = max(night_(), (1.0 - smoothstep(0.45, 0.62, phase)) * 0.45);
    if (lit > 0.0 && uv.y > water.x - 0.09 && uv.y < water.x + 0.1 && water.z > 0.0) col += lamps(uv, wet, skyK) * lit;
    col += wetNight * night_() * (1.0 - tree);
    // (the town's lamps: gas-yellow, some whiter, by quarters)
    vec3 lampC = mix(vec3(1.0, 0.68, 0.32), vec3(1.0, 0.88, 0.68), smoothstep(0.45, 0.75, noise(up * vec2(160.0, 420.0))));
    if (far >= 0.0) col += lit * (lampC * aside.g * 1.25 + mix(vec3(L), c, 0.35) * vec3(1.1, 0.74, 0.4) * aside.b * 1.1) * (1.0 - tree);
    // (a palace under its lamps: its front floodlit from below, a warm light in some of its windows, the town's about it)
    if (litK > 0.0 && lit > 0.0 && far < 0.0 && uv.y < footAt) {
      vec2 e = abs(gx + gy) * 0.25;
      float pane = 4.0 - textureLod(tDepth, uv + e, 0.0).a - textureLod(tDepth, uv - e, 0.0).a - textureLod(tDepth, uv + e * vec2(1.0, -1.0), 0.0).a - textureLod(tDepth, uv - e * vec2(1.0, -1.0), 0.0).a;
      pane = clamp(pane / 2.2, 0.0, 1.0);
      float front = step(abs(uv.x - 0.5), 0.242) * step(place.y + 0.004, uv.y);   // (the palace's own windows, as they were)
      col += lit * litK * mix(mix(vec3(L), c, 0.35) * vec3(1.1, 0.74, 0.4), pow(max(c, 0.0), vec3(1.25)) * vec3(1.24, 0.86, 0.4), front) * info.b * 1.1;
      // (what of the palace's windows glows: not their bars and the wall about them, their slats the less; the gates under the landing the other way about,
      // the iron dark before the lit hall)
      float gate = step(place.y + 0.0985, uv.y), glows = mix(smoothstep(0.52, 0.36, L) * (0.62 + 1.5 * L), smoothstep(0.2, 0.5, L), gate);
      vec3 lampLit = mix(lampC * (0.78 + 0.3 * L), mix(vec3(1.06, 0.6, 0.24), vec3(1.03, 0.66, 0.3), night_()) * glows, front);
      pane *= mix(lit, smoothstep(0.0, 0.5, lit) * mix(smoothstep(0.52, 0.36, L), 1.0, gate), front);
      col = mix(col, lampLit, pane * litK * (1.0 - tree));
    }
  }
  float n = hash(gl_FragCoord.xy) - 0.5;
  gl_FragColor = vec4(col + n / 255.0, 1.0);
}`;

// (the near side as the Lunar Reconnaissance Orbiter mapped it, public domain: tools/study_assets/build_moon.py)
let moon = null;
const moonTex = () => (moon ||= new THREE.TextureLoader().load('img/moon.jpg?v=1798115315'));

// the photograph set up for an eye at eye0 (metres, from org) looking across the desk at the window:
// its horizon at the eye's level, wide enough to fill the window (win: x0 x1 z0 z1, at y = yw) with
// room to move about
function photoPane({ texOf, camPos, org, unitM }, { eye0, yw, win }) {
  const { meta, photo, depth } = view, aspect = meta.aspect || photo.width / photo.height;
  const D = yw - eye0[1], halfX = Math.max(-win[0] + eye0[0], win[1] - eye0[0]) / D;
  const up = (win[3] - eye0[2]) / D, down = (eye0[2] - win[2]) / D;
  const w = Math.max(meta.span, halfX * 2.12, up / Math.max(.05, meta.horizon - .004) * aspect, meta.ground ? 0 : down / Math.max(.05, 1 - meta.horizon - .004) * aspect);   // (what lies lower than its foot, the ground by itself)
  // (the same pictures whatever the window's size: laid on the card once, and let go of)
  const tex = (key, img, o) => forever('view|' + key, () => texOf(img(), o));
  // (past its edges, looked at from far round: mirrored on, never drawn out into stripes)
  const tp = tex('photo', () => photo, {}); tp.anisotropy = 8; tp.wrapS = tp.wrapT = THREE.MirroredRepeatWrapping;
  const td = tex('depth', () => depth, { mip: false }); td.wrapS = td.wrapT = THREE.MirroredRepeatWrapping;
  const patch = (i) => { const t = tex('ground' + i, () => { const [c, x] = blank(1024, 1024); x.drawImage(view.ground, i * 1024, 0, 1024, 1024, 0, 0, 1024, 1024); return c; }, { repeat: true }); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  const tl = view.ground ? patch(0) : tp, tw = view.ground ? patch(1) : tp;
  const ts = view.ground ? tex('sides', () => view.sides, {}) : tp, tk = view.ground ? tex('sidesSky', () => view.sidesSky, { mip: false }) : td; ts.anisotropy = 4;
  const tn = view.ground ? tex('plan', () => view.plan, {}) : tp, tf = view.ground ? tex('form', () => view.form, {}) : td, tt = view.ground ? tex('woods', () => view.woods, {}) : tp;
  if (view.ground) { tn.anisotropy = tf.anisotropy = 8; tt.anisotropy = 4; for (const t of [tn, tf]) t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; }
  view.ground?.close?.();                              // (its two halves painted)
  const lights = Array.from({ length: LIGHTS }, (_, i) => new THREE.Vector4(...(meta.lights?.[i] || [0, 0, 1, 0])));
  const m = new THREE.ShaderMaterial({
    uniforms: { camPos, org: { value: org }, unitM: { value: unitM }, phase: { value: 1 }, time: { value: 0 }, tNoise: { value: noiseTex() },
      eye0: { value: new THREE.Vector3(...eye0) }, aspect: { value: aspect },
      // (the nearest of it taken to stand a metre and a half out of the window; the eye's movement
      // counted a little more than it is: what is near and far told apart as the head moves)
      qn: { value: 1 / (D + 1.6) },
      place: { value: new THREE.Vector4(meta.center, meta.horizon, w, w / aspect) },
      tPhoto: { value: tp }, tDepth: { value: td }, tLawn: { value: tl }, tWalk: { value: tw }, tPlan: { value: tn }, tForm: { value: tf }, tWoods: { value: tt }, woodsAt: { value: new THREE.Vector4(...(meta.woodsAt || [0, 1, 0, 1])) }, planAt: { value: new THREE.Vector4(...(meta.planAt || [0, 0, 1, 1])) }, high: { value: meta.high || 30 }, ground: { value: view.ground ? 1 : 0 }, tSides: { value: ts }, tSidesSky: { value: tk }, round_: { value: meta.round || .7 }, lights: { value: lights }, nLights: { value: Math.min(LIGHTS, meta.lights?.length || 0) },
      water: { value: new THREE.Vector3(meta.shore || 0, meta.water || 0, meta.water > meta.shore ? 1 : 0) },
      foot: { value: new THREE.Vector4(...(meta.foot || [.558, .888, .154, .055])) }, footAt: { value: meta.footAt || .945 }, litK: { value: meta.lit || 0 },
      moonAt: { value: new THREE.Vector2(...(meta.moon || [.68, .1])) }, tStars: { value: view.ground ? starMap(effectiveSunDate(skyMode())) : null }, tMoon: { value: moonTex() },
      tFine: { value: PLAIN }, fineAt: { value: new THREE.Vector4(...(meta.fine || [0, 0, 1, 1])) }, fine: { value: 0 } },
    vertexShader: VS, fragmentShader: PHOTO_FS, side: THREE.DoubleSide,
  });
  return { material: m, textures: view.ground ? [tp, td, tl, tw, tn, tf, tt, ts, tk] : [tp, td] };
}

let paintings = null;
const paint = () => (paintings ||= { far: paintFar(), mid: paintMid(), near: paintNear(), bal: paintBalustrade(), eaves: paintEaves(), noise: noiseTex() });

// the pane behind the window: kit { texOf, camPos (uniform), org: Vector3, unitM }; quads: the corners of each
// (world); at: { eye0, yw, win } as photoPane
const blank = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
export function makeOutdoor(kit, quad, at) {
  const { org, unitM } = kit;
  const { material: m, textures } = view && at ? photoPane(kit, at) : paintedPane(kit);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(quad.flat(2), 3));
  g.setIndex(quad.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => k + i * 4)));
  const mesh = new THREE.Mesh(g, m);
  // (after the walls and the window's woodwork, so that the depth they leave spares what is hidden:
  // its march through the photograph is the dearest thing in the room; the glass over it still after)
  mesh.frustumCulled = false; mesh.renderOrder = -11.5;
  m.transparent = true;
  return { mesh, material: m, textures, photo: !!(view && at), credit: view?.meta.credit,
    // (the field glass: to hand, its picture got; and before the eye)
    lens(near, held) { if (!m.uniforms.tFine) return; m.uniforms.fine.value = held ? 1 : 0; fineTex(near, (t) => { m.uniforms.tFine.value = t; }); },
    // Seen from E (world), what lies far off along the slopes a (aside), b (up) is drawn as if along k·a + x, k·b + z: [k, x, z],
    // PHOTO_FS's drawing toward the desk's view. As one walks it changes, and what is out there moves on the window by more than the eye's turn
    slope(E) {
      const e = m.uniforms.eye0?.value; if (!e) return [1, 0, 0];
      const r = E.clone().sub(org).divideScalar(unitM).sub(e), q = m.uniforms.qn.value, ss = (t) => t * t * (3 - 2 * t);
      const back = .62 * ss(clamp((r.length() - .35) / 2.05, 0, 1)) * ss(clamp(r.y / -.3, 0, 1)) * q;
      return [1 - back * r.y, back * r.x, back * r.z];
    },
    set(phase, time) {
      m.uniforms.phase.value = phase; m.uniforms.time.value = time;
      if (phase < .5 && m.uniforms.tStars?.value) starMap(effectiveSunDate(skyMode()));
    } };
}
function paintedPane({ texOf, camPos, org, unitM }) {
  const P = paint();
  const tex = (p) => { const t = texOf(p.c); t.keep = false; t.anisotropy = 8; return t; };
  const textures = [tex(P.far), tex(P.mid), tex(P.near), tex(P.bal), tex(P.eaves)];
  const v = (b) => new THREE.Vector4(...b);
  const m = new THREE.ShaderMaterial({
    uniforms: { camPos, org: { value: org }, unitM: { value: unitM }, phase: { value: 1 }, time: { value: 0 }, tNoise: { value: P.noise },
      tFar: { value: textures[0] }, tMid: { value: textures[1] }, tNear: { value: textures[2] }, tBal: { value: textures[3] }, tEaves: { value: textures[4] },
      bFar: { value: v(P.far.box) }, bMid: { value: v(P.mid.box) }, bNear: { value: v(P.near.box) }, bBal: { value: v(P.bal.box) }, bEaves: { value: v(P.eaves.box) } },
    vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide,
  });
  return { material: m, textures };
}
