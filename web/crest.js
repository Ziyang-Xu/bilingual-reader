// The gilt crest over each of the Habsburg portraits (§7.1), after the Kronprinzenwerk's boards: the
// double-headed eagle (wings raised, three rows of feathers, each head crowned, tail fanned, claws), on its
// breast Austria's red shield with the white fess; over it the imperial crown (Rudolf II's: the halves of
// its mitre, the arch, orb, cross and sapphire); spread below, two palm fronds and inside them two laurel
// branches with their berries, tied with a ribbon whose ends fork. Carved as a height field, every part a
// rounded form; from it the mesh and, baked, its old gilding: dark in the hollows, caught on the upper
// turnings, the red bole showing where it has worn, the fess in silver.
import * as THREE from './vendor/three.module.js';

const RES = 3;                                   // px to a mm
const X0 = -160, X1 = 160, Z0 = -16, Z1 = 172;   // the field, mm (z = 0: the top of the frame)
const CW = (X1 - X0) * RES, CH = (Z1 - Z0) * RES;
let OZ = 0;                                      // (raised by: the crown stands over the eagle)
const PX = (x) => (x - X0) * RES, PY = (z) => (Z1 - z - OZ) * RES;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// points of a cubic from a through b, c to d (mm)
const cubic = (a, b, c, d, n = 24) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, u = 1 - t;
  return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
});
const mirror = (pts) => pts.map(([x, z]) => [-x, z]);
const oval = (cx, cz, rx, rz, n = 40) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * Math.PI * 2) * rx, cz + Math.sin(i / n * Math.PI * 2) * rz]);

function carve() {
  const H = new Float32Array(CW * CH), cov = new Float32Array(CW * CH), tint = new Uint8Array(CW * CH);
  const scratch = document.createElement('canvas'); scratch.width = CW; scratch.height = CH;
  const sx = scratch.getContext('2d', { willReadFrequently: true });

  // a flat part with rounded edges: standing h0 proud, doming a further amp within r of its outline
  function part(pts, { h0 = 0, amp = 3, r = 3, tone = 0 } = {}) {
    const xs = pts.map((p) => PX(p[0])), ys = pts.map((p) => PY(p[1]));
    const bx = Math.max(0, Math.floor(Math.min(...xs)) - 2), by = Math.max(0, Math.floor(Math.min(...ys)) - 2);
    const w = Math.min(CW, Math.ceil(Math.max(...xs)) + 3) - bx, h = Math.min(CH, Math.ceil(Math.max(...ys)) + 3) - by;
    if (w <= 0 || h <= 0) return;
    sx.clearRect(bx, by, w, h);
    sx.beginPath(); pts.forEach((p, i) => (i ? sx.lineTo(PX(p[0]), PY(p[1])) : sx.moveTo(PX(p[0]), PY(p[1])))); sx.closePath(); sx.fill();
    const a = sx.getImageData(bx, by, w, h).data, d = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) d[i] = a[i * 4 + 3] > 127 ? 1e6 : 0;
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[y * w + x]) d[y * w + x] = Math.min(d[y * w + x], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414);
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) if (d[y * w + x]) d[y * w + x] = Math.min(d[y * w + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const A = a[(y * w + x) * 4 + 3] / 255; if (!A) continue;
      const i = (y + by) * CW + x + bx, t = Math.min(1, d[y * w + x] / (r * RES));
      const z = d[y * w + x] ? h0 + amp * Math.sqrt(t * (2 - t)) : h0 * A;
      if (z > H[i]) { H[i] = z; tint[i] = tone; }
      if (A > cov[i]) cov[i] = A;
    }
  }
  // a pearl or jewel: a cabochon of radius r standing on h0 (ex: stretched in z)
  function bead(cx, cz, r, h0 = 0, { ex = 1, tone = 0 } = {}) {
    const px = PX(cx), py = PY(cz), R = r * RES;
    for (let y = Math.floor(py - R * ex - 1); y <= Math.ceil(py + R * ex + 1); y++) for (let x = Math.floor(px - R - 1); x <= Math.ceil(px + R + 1); x++) {
      if (x < 0 || y < 0 || x >= CW || y >= CH) continue;
      const d = Math.hypot(x + 0.5 - px, (y + 0.5 - py) / ex), A = clamp01(R - d + 0.5); if (!A) continue;
      const i = y * CW + x, z = h0 + Math.sqrt(Math.max(0, R * R - d * d)) / RES;
      if (z > H[i]) { H[i] = z; tint[i] = tone && d < R * 0.92 ? tone : 0; }
      if (A > cov[i]) cov[i] = A;
    }
  }
  // a stem or moulding of round section along a line: radius r0 to r1
  function tube(pts, r0, r1 = r0, h0 = 0) {
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k], len = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s <= len; s += 0.35) {
        const t = len ? s / len : 0, r = lerp(r0, r1, (k - 1 + t) / (pts.length - 1));
        bead(lerp(ax, bx, t), lerp(az, bz, t), r, h0);
      }
    }
  }
  // a line cut into what is there: w half wide, depth deep
  function groove(pts, w, depth) {
    const near = new Map();
    for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k], len = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s <= len; s += 0.3) {
        const px = PX(lerp(ax, bx, len ? s / len : 0)), py = PY(lerp(az, bz, len ? s / len : 0)), R = w * RES;
        for (let y = Math.floor(py - R); y <= Math.ceil(py + R); y++) for (let x = Math.floor(px - R); x <= Math.ceil(px + R); x++) {
          const q = Math.hypot(x + 0.5 - px, y + 0.5 - py) / R; if (q >= 1 || x < 0 || y < 0 || x >= CW || y >= CH) continue;
          const i = y * CW + x; if (!(near.get(i) < q)) near.set(i, q);
        }
      }
    }
    for (const [i, q] of near) if (cov[i]) H[i] = Math.max(0, H[i] - depth * (1 - q * q));
  }

  // a leaf on a stem: from p along angle ang, L long, W wide (the widest at f0 of its length), its midrib cut
  const leaf = (p, ang, L, W, h0, { f0 = .4, rib = true, curl = 0 } = {}) => {
    const u = [Math.cos(ang), Math.sin(ang)], v = [-u[1], u[0]];
    const q = (f, g) => [p[0] + u[0] * L * f + v[0] * W * (g + curl * f * f), p[1] + u[1] * L * f + v[1] * W * (g + curl * f * f)];
    part([...cubic(q(0, 0), q(f0 * .5, 1.15), q(f0 + .3, 1.05), q(1, 0)), ...cubic(q(1, 0), q(f0 + .3, -1.05), q(f0 * .5, -1.15), q(0, 0))], { h0, amp: 2.6, r: W * .85 });
    if (rib) groove([q(.08, 0), q(.5, curl * .25), q(.9, curl * .8)], Math.max(.45, W * .16), 1.1);
  };
  const walk = (pts) => (t) => { const i = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1))), a = pts[i], b = pts[i + 1]; return { p: a, a: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };

  // ---------------- the palms, swept out along the top of the frame (as under the crowns on the
  // Kronprinzenwerk's board), and over them the laurel, in pairs of leaves with their berries
  for (const s of [-1, 1]) {
    const rib = cubic([s * 6, 2], [s * 46, -6], [s * 104, 6], [s * 152, 26], 70), at = walk(rib);
    tube(rib, 1.9, .6, 1);
    for (let t = .06; t < .985; t += .028) {
      const { p, a } = at(t), L = 27 * (1 - t * .6), k = Math.round(t / .028);
      for (const side of [-1, 1]) leaf(p, a + side * s * (.75 + .3 * t) * (side > 0 ? 1 : .8), L, L * .09, 1.2 + (k % 2) * .5, { f0: .3, rib: false, curl: side * s * .5 });
    }
    const st = cubic([s * 9, 8], [s * 42, 24], [s * 86, 22], [s * 128, 44], 64), go = walk(st);
    tube(st, 2, .8, 3.2);
    let k = 0;
    for (let t = .08; t < .97; t += .085, k++) {
      const { p, a } = go(t), L = 20 - 8 * t;
      for (const side of [-1, 1]) leaf(p, a + side * s * 1.0, L * 1.1, L * .32, 4 + (k % 2) * .8, { f0: .45, curl: side * s * .3 });
      if (k % 3 === 1) {
        const n = [-Math.sin(a), Math.cos(a)];
        for (const [f, g, r] of [[0, 3.2, 2.1], [3.2, 4.8, 1.9], [-1.4, 6.1, 1.7]]) bead(p[0] + s * f * Math.cos(a) + n[0] * g * s, p[1] + n[1] * g * s + 1, r, 6.4);
      }
    }
    leaf(go(.985).p, go(.985).a, 13, 3.6, 4.4);
    // (the ribbon that ties them: a loop each side and a long tail, swallow-cut, fluttering out)
    const loop = [...cubic([s * 2, 6], [s * 13, 19], [s * 30, 13], [s * 27, 3]), ...cubic([s * 27, 3], [s * 22, -4], [s * 11, 1], [s * 2, 5])];
    part(loop, { h0: 7, amp: 2.4, r: 3 });
    groove(cubic([s * 6, 8], [s * 13, 13], [s * 22, 11], [s * 24, 5]), 1.5, 1.6);
    const tail = [...cubic([s * 3, 4], [s * 16, -6], [s * 34, 0], [s * 52, -10]), [s * 47, -12], [s * 53, -15.5],
      ...cubic([s * 40, -13.5], [s * 27, -6], [s * 14, -9], [0, 1])];
    part(tail, { h0: 6, amp: 2, r: 2.4 });
    groove(cubic([s * 4, 1], [s * 17, -6], [s * 33, -3], [s * 46, -11]), 1, 1);
  }
  bead(0, 5, 4.8, 8.5, { ex: .8 });                              // (the knot)

  // ---------------- the double eagle (the Kronprinzenwerk's: as on its board), wings spread, a shield
  // on its breast in red, white and red
  for (const s of [-1, 1]) {
    // (the wing: its top a bow from the shoulder up and out; three rows of feathers hung from it, the
    // longest outermost)
    const top = cubic([s * 8, 42], [s * 16, 60], [s * 30, 76], [s * 50, 74], 30), wt = walk(top);
    part([...top, [s * 52, 56], [s * 34, 34], [s * 10, 28]], { h0: 9, amp: 3, r: 4 });
    for (const [row, h0, len, from] of [[0, 10.5, 1, .15], [1, 12, .62, .2], [2, 13.4, .36, .25]]) {
      for (let k = 0; k < 8; k++) {
        const t = from + k * (.97 - from) / 7, { p } = wt(t);
        const ang = -Math.PI / 2 + s * (.12 + t * .62) - s * row * .06, L = (14 + t * 22) * len + 6;
        leaf([p[0], p[1] - row * 4.5], ang, L, 3.1 - row * .5, h0, { f0: .55, curl: s * .2 });
      }
    }
    // (the neck, curved out to the head; the head, its open beak and tongue, a small crown on it)
    tube(cubic([s * 3, 40], [s * 6, 54], [s * 16, 54], [s * 18, 62]), 3.8, 2.6, 12);
    part(oval(s * 19.5, 64.5, 5, 4.2), { h0: 14, amp: 2.4, r: 2.4 });
    part([[s * 23.6, 66.8], [s * 31, 64.4], [s * 27, 62.2], [s * 23.8, 62.4]], { h0: 14.6, amp: 1.2, r: 1 });
    bead(s * 20.8, 65.8, 1.1, 16.6, { tone: 1 });
    part([[s * 16, 68], [s * 23.4, 68], [s * 24, 73.4], [s * 21.6, 71.2], [s * 19.7, 74.2], [s * 17.8, 71.2], [s * 15.4, 73.4]], { h0: 15, amp: 1.4, r: 1 });
    // (the tail feathers, a fan; the legs and their claws)
    for (let k = 0; k < 3; k++) leaf([s * 1.5 * k, 14], -Math.PI / 2 + s * (.14 + k * .2), 13 - k, 2.8, 10 + k * .3, { f0: .6 });
    tube(cubic([s * 6, 20], [s * 10, 16], [s * 14, 15], [s * 17, 13]), 1.8, 1.1, 11);
    for (const d of [-.5, 0, .5]) tube([[s * 17, 13], [s * (19 + d * 2), 10 + d * 3]], .9, .5, 11.4);
  }
  part(oval(0, 30, 10, 15), { h0: 12, amp: 3.4, r: 6 });                         // (its body)
  // (the shield: red, a white fess)
  const shield = [[-7.5, 39], [7.5, 39], [7.5, 28], ...cubic([7.5, 28], [7.5, 21], [3, 18.5], [0, 17]), ...cubic([0, 17], [-3, 18.5], [-7.5, 21], [-7.5, 28])];
  part(shield, { h0: 15, amp: 1.2, r: 1.2, tone: 1 });
  part([[-7.2, 31.4], [7.2, 31.4], [7.2, 26], [-7.2, 26]], { h0: 16.4, amp: .5, r: .6, tone: 3 });
  tube([...shield, shield[0]], .8, .8, 16.6);

  OZ = 24;                                                        // (the crown over the eagle's heads)
  // ---------------- the crown: lappets, mitre, circlet, fleurons, arch, orb and cross
  const half = [...cubic([-30, 66], [-37, 86], [-34, 107], [-19, 112]), ...cubic([-19, 112], [-10, 114], [-5.5, 107], [-5, 98]), [-5, 66]];
  const edge = [...cubic([-27, 68], [-33, 87], [-30, 104], [-18.5, 108]), ...cubic([-18.5, 108], [-12, 109.5], [-9, 104], [-8.5, 96]), [-8.5, 68]];
  for (const side of [(p) => p, mirror]) {
    part(side(half), { h0: 4, amp: 8, r: 13 });
    tube(side(edge), 1.25, 1.25, 10.2);
    for (let i = 3; i < edge.length - 3; i += 4) bead(side(edge)[i][0], edge[i][1], 1.5, 11);
    // (a flower on a stalk worked in each half)
    const s = side === mirror ? 1 : -1;
    tube(cubic([s * 17, 68], [s * 21, 76], [s * 15, 82], [s * 18.5, 90]), 0.9, 0.7, 11.4);
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + 0.3; bead(s * 18.5 + Math.cos(a) * 3.4, 92 + Math.sin(a) * 3.4, 2, 11.2); }
    bead(s * 18.5, 92, 1.9, 12.4);
    for (const [dx, z] of [[3.6, 77], [-3.8, 82]]) bead(s * 17.5 + s * dx, z, 2.2, 10.8, { ex: 0.62 });
  }
  // (the arch, from front to back over the middle, set with pearls)
  part([[-4.6, 64], [4.6, 64], [4, 113], [0, 116.5], [-4, 113]], { h0: 9, amp: 4.5, r: 4 });
  for (let z = 85; z <= 110; z += 5.4) bead(0, z, 2.3, 12.4);
  // (the circlet: bowed to the front, rows of pearls at its edges, jewels between)
  const band = [...cubic([-35, 68], [-20, 64.5], [20, 64.5], [35, 68]), ...cubic([35, 55], [20, 50.5], [-20, 50.5], [-35, 55])];
  part(band, { h0: 8, amp: 6.5, r: 8 });
  for (let x = -33; x <= 33.1; x += 4.4) { const dip = 1 - (x / 35) ** 2; bead(x, 67.2 - 2.4 * dip, 2.1, 11.4 + dip * 2); bead(x, 54.4 - 3.2 * dip, 2.1, 11.4 + dip * 2); }
  for (const [x, rx, tone] of [[0, 4.6, 1], [-13, 3.2, 2], [13, 3.2, 2], [-24, 2.6, 1], [24, 2.6, 1]]) {
    const dip = 1 - (x / 35) ** 2, z = 60.8 - 2.8 * dip;
    bead(x, z, rx + 1.5, 10 + dip * 3, { ex: 1.05 }); bead(x, z, rx, 12.6 + dip * 3, { ex: 1.12, tone });
  }
  // (fleurons: a lily in front, halves of two at the sides)
  const lily = (cx, cz, k) => {
    const q = (x, z) => [cx + x * k, cz + z * k];
    part([...cubic(q(0, 1), q(-7, 8), q(-5.5, 16), q(0, 23)), ...cubic(q(0, 23), q(5.5, 16), q(7, 8), q(0, 1))], { h0: 12, amp: 4, r: 4 * k });
    groove([q(0, 4), q(0, 19)], 0.8 * k, 1.5);
    for (const s of [-1, 1]) {
      part([...cubic(q(s * 2, 1), q(s * 4, 12), q(s * 13, 17), q(s * 15, 11)), ...cubic(q(s * 15, 11), q(s * 15.5, 7), q(s * 11, 6.5), q(s * 11.5, 10)), ...cubic(q(s * 11.5, 10), q(s * 8, 10), q(s * 5, 5), q(s * 3.5, 0))], { h0: 11, amp: 3, r: 2.6 * k });
      bead(...q(s * 13.2, 9.6), 1.5 * k, 12.4);
    }
    part([q(-6, -0.5), q(6, -0.5), q(5, 3.6), q(-5, 3.6)], { h0: 13, amp: 2.2, r: 1.6 });
  };
  lily(0, 66, 1);
  lily(-27, 67.5, 0.72); lily(27, 67.5, 0.72);
  // (orb, cross and the sapphire on it)
  bead(0, 122, 6.8, 9);
  groove([[-6.6, 121.4], [-3, 120.4], [3, 120.4], [6.6, 121.4]], 1, 1.8);
  groove([[0, 122], [0, 128]], 0.8, 1.2);
  part([[-1.9, 128], [1.9, 128], [2.2, 142], [-2.2, 142]], { h0: 9, amp: 3, r: 2 });
  part([[-6.6, 133.6], [6.6, 133.2], [6.6, 137.2], [-6.6, 136.8]], { h0: 9.4, amp: 2.8, r: 1.8 });
  for (const [x, z] of [[-7, 135.2], [7, 135.2]]) bead(x, z, 2.1, 9.6);
  bead(0, 142.4, 2.7, 10.6, { tone: 2 });
  OZ = 0;
  return { H, cov, tint };
}

// two passes of a running box over a field
function blur(src, r) {
  const a = Float32Array.from(src), b = new Float32Array(src.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < CH; y++) { let s = 0; for (let x = -r; x < CW; x++) { if (x + r < CW) s += a[y * CW + x + r]; if (x - r - 1 >= 0) s -= a[y * CW + x - r - 1]; if (x >= 0) b[y * CW + x] = s / (2 * r + 1); } }
    for (let x = 0; x < CW; x++) { let s = 0; for (let y = -r; y < CH; y++) { if (y + r < CH) s += b[(y + r) * CW + x]; if (y - r - 1 >= 0) s -= b[(y - r - 1) * CW + x]; if (y >= 0) a[y * CW + x] = s / (2 * r + 1); } }
  }
  return a;
}

// old gilding on the carving: its colour from the form (hollows dark, upper turnings caught)
function gild({ H, cov, tint }, rng) {
  const c = document.createElement('canvas'); c.width = CW; c.height = CH;
  const x = c.getContext('2d'), img = x.createImageData(CW, CH), d = img.data;
  const soft = blur(H, 7), L = [-0.38, 0.62, 0.68], ll = Math.hypot(...L);
  const wear = new Float32Array(CW * CH);
  for (let k = 0; k < 5200; k++) {
    const px = rng() * CW, py = rng() * CH, r = 1 + rng() * 3.4, v = rng();
    for (let y = Math.max(0, py - r | 0); y < Math.min(CH, py + r + 1); y++) for (let xx = Math.max(0, px - r | 0); xx < Math.min(CW, px + r + 1); xx++) {
      const q = Math.hypot(xx - px, y - py) / r; if (q < 1) wear[y * CW + xx] = (v - 0.5) * (1 - q);
    }
  }
  for (let y = 0; y < CH; y++) for (let xx = 0; xx < CW; xx++) {
    const i = y * CW + xx; if (!cov[i]) continue;
    const gx = (H[i + (xx < CW - 1 ? 1 : 0)] - H[i - (xx > 0 ? 1 : 0)]) * RES / 2;
    const gz = (H[i - (y > 0 ? CW : 0)] - H[i + (y < CH - 1 ? CW : 0)]) * RES / 2;
    const nl = Math.hypot(gx, 1, gz), lit = (-gx * L[0] + L[1] - gz * L[2]) / (nl * ll);
    const hollow = clamp01((soft[i] - H[i]) / 2.2), high = clamp01((H[i] - soft[i]) / 2.6);
    const w = wear[i];
    let col = [196, 158, 88];
    if (w < -0.18 && high > 0.25) col = [132, 70, 42];                        // (the bole, where worn)
    if (tint[i] === 1) col = [128, 30, 26]; else if (tint[i] === 2) col = [38, 56, 96]; else if (tint[i] === 3) col = [214, 208, 194];   // (garnet or red enamel, sapphire, silver)
    const shade = 0.72 + 0.5 * (lit - 0.62) + high * 0.3 + w * 0.22 + (rng() - 0.5) * 0.08;
    const spark = tint[i] ? clamp01((lit - 0.9) * 9) * 150 : clamp01((lit - 0.8) * 3.2) * 84;
    for (let k = 0; k < 3; k++) {
      const deep = [58, 36, 16][k];
      d[i * 4 + k] = Math.max(0, Math.min(255, lerp(col[k] * shade, deep, hollow * 0.82) + spark * [1, 0.92, 0.66][k]));
    }
    d[i * 4 + 3] = Math.round(cov[i] * 255);
  }
  x.putImageData(img, 0, 0);
  return c;
}

// its shadow on the wall behind: the outline, soft, cast down and to the right
function shadowOf({ cov }) {
  const soft = blur(cov, 12), c = document.createElement('canvas'); c.width = CW / 3; c.height = CH / 3;
  const x = c.getContext('2d'), img = x.createImageData(c.width, c.height);
  for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) img.data[(y * c.width + xx) * 4 + 3] = Math.round(clamp01(soft[(y * 3 + 1) * CW + xx * 3 + 1] * 1.1) * 120);
  x.putImageData(img, 0, 0);
  return c;
}

// the carving as a mesh facing -y, its back at y = 0 (u, v over the field, v from its top)
function meshOf({ H, cov }, step = 1.25) {
  const nx = Math.round((X1 - X0) / step) + 1, nz = Math.round((Z1 - Z0) / step) + 1;
  const P = new Float32Array(nx * nz * 3), U = new Float32Array(nx * nz * 2), on = new Uint8Array(nx * nz), I = [];
  const at = (F, x, y) => F[Math.min(CH - 1, Math.max(0, y)) * CW + Math.min(CW - 1, Math.max(0, x))];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = X0 + (X1 - X0) * i / (nx - 1), z = Z0 + (Z1 - Z0) * j / (nz - 1), px = Math.round(PX(x)), py = Math.round(PY(z));
    let h = 0, c = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { h += at(H, px + a, py + b); c = Math.max(c, at(cov, px + a * 2, py + b * 2)); }
    const n = j * nx + i;
    P.set([x, -h / 9, z], n * 3); U.set([i / (nx - 1), 1 - j / (nz - 1)], n * 2); on[n] = c > 0.02 ? 1 : 0;
  }
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx + 1, d = a + nx;
    if (on[a] || on[b] || on[c] || on[d]) I.push(a, b, c, a, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  geo.setIndex(I);
  geo.computeVertexNormals();
  return geo;
}

// carved once; the geometry is handed out fresh each time (its owner disposes of it)
let kept = null;
export function makeCrest(rng) {
  if (!kept) {
    const field = carve();
    kept = { map: gild(field, rng), shadow: shadowOf(field), geo: meshOf(field) };
  }
  return { map: kept.map, shadow: kept.shadow, geo: kept.geo.clone(), x: [X0, X1], z: [Z0, Z1] };
}
