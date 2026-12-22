// Looks at a bake: slices of the probe grid as PNGs (the scene's cross-section drawn over them, so a
// leak through a wall or a board shows), a table of the sky's irradiance at places in the room, and,
// with a compiled bake.cpp, the lookup at surface points (as irradiance.js does it, pushed 0.6 cell
// along the normal) against the light traced at those very points.
//   node tools/bake/slices.mjs [bake dir] [--out physics/keep/s17] [--bin path/to/bake]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const out = opt('--out', path.join(root, 'physics/keep/s17'));
const bin = opt('--bin', null);
const dir = args[0] || path.join(root, 'web/assets/bake');

const J = JSON.parse(fs.readFileSync(path.join(dir, 'room.json'), 'utf8'));
const [nx, ny, nz] = J.n, N = nx * ny * nz;
const raw = fs.readFileSync(path.join(dir, 'room.bin'));
const half = new Uint16Array(raw.buffer, raw.byteOffset, raw.length / 2);
const unhalf = (h) => { const e = (h >> 10) & 31, m = h & 1023, s = h & 0x8000 ? -1 : 1; return s * (e === 0 ? m * 2 ** -24 : e === 31 ? NaN : (1 + m / 1024) * 2 ** (e - 15)); };
const data = Float32Array.from(half, unhalf);
let bad = 0; for (const v of data) if (!Number.isFinite(v)) bad++;

// trilinear, clamped, as the sampler does it: (R0, R1) of texture t at mm
function sample(t, p) {
  const i0 = [0, 0, 0], f = [0, 0, 0];
  for (let k = 0; k < 3; k++) { const n = J.n[k], x = Math.max(0, Math.min(n - 1, (p[k] - J.org[k]) / J.cell[k] - 0.5)); i0[k] = Math.min(n - 2, Math.floor(x)); f[k] = x - i0[k]; }
  const r = [0, 0, 0, 0];
  for (let c = 0; c < 8; c++) {
    const d = [c & 1, (c >> 1) & 1, c >> 2];
    const w = (d[0] ? f[0] : 1 - f[0]) * (d[1] ? f[1] : 1 - f[1]) * (d[2] ? f[2] : 1 - f[2]);
    const at = 4 * (t * N + i0[0] + d[0] + nx * (i0[1] + d[1] + ny * (i0[2] + d[2])));
    for (let k = 0; k < 4; k++) r[k] += w * data[at + k];
  }
  return r;
}
// irradiance.js's irrEval
function evalSH(s, n) {
  const r0 = Math.max(s[0], 1e-6), l = Math.hypot(s[1], s[2], s[3]), k = Math.min(l / r0, 1);
  const q = 0.5 + 0.5 * (s[1] * n[0] + s[2] * n[1] + s[3] * n[2]) / Math.max(l, 1e-6);
  const p = 1 + 2 * k, a = (1 - k) / (1 + k);
  return r0 * (a + (1 - a) * (p + 1) * Math.max(q, 1e-4) ** p);
}
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const pushed = (p, n) => { const d = 0.6 * Math.hypot(n[0] * J.cell[0], n[1] * J.cell[1], n[2] * J.cell[2]); return p.map((v, k) => v + n[k] * d); };
// the four groups' irradiance/pi at a surface point: [sky r, g, b, sconces, lamps, fill]
const lookup = (p, n) => { const q = pushed(p, n); return [0, 1, 2, 3, 4, 5].map((t) => evalSH(sample(t, q), n)); };

// ---------------------------------------------------------------- PNG
const CRC = Int32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(type, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
function png(file, w, h, rgb) {
  const rows = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(rows, y * (1 + w * 3) + 1);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
}

// ---------------------------------------------------------------- slices: R0 (the mean radiance), a panel a group
const tris = (() => { const b = fs.readFileSync(path.join(dir, 'scene.bin')); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); })();
const PX = 6;   // mm a pixel
const lo = J.org, hi = J.org.map((v, k) => v + J.n[k] * J.cell[k]);
// ax: the axis cut, at; u, v: the axes across and up
function cut(ax, at) {
  const [u, v] = ax === 2 ? [0, 1] : ax === 0 ? [1, 2] : [0, 2];
  const w = Math.ceil((hi[u] - lo[u]) / PX), h = Math.ceil((hi[v] - lo[v]) / PX), segs = [];
  for (let i = 0; i < tris.length; i += 9) {
    const P = [0, 3, 6].map((o) => [tris[i + o], tris[i + o + 1], tris[i + o + 2]]), hit = [];
    for (let e = 0; e < 3; e++) { const a = P[e], b = P[(e + 1) % 3], da = a[ax] - at, db = b[ax] - at; if ((da < 0) !== (db < 0)) { const s = da / (da - db); hit.push([a[u] + (b[u] - a[u]) * s, a[v] + (b[v] - a[v]) * s]); } }
    if (hit.length === 2) segs.push(hit);
  }
  return { ax, at, u, v, w, h, segs };
}
const GROUPS = [['sky', [0, 1, 2]], ['sconces', [3]], ['lamps', [4]], ['fill', [5]]];
function panels(c, name, across) {
  const gap = 8, cols = across, rowsN = Math.ceil(GROUPS.length / cols), W = cols * c.w + (cols - 1) * gap, H = rowsN * c.h + (rowsN - 1) * gap;
  const img = new Uint8Array(W * H * 3).fill(255), gains = [];
  GROUPS.forEach(([g, ts], gi) => {
    const val = new Float32Array(c.w * c.h * 3), p = [0, 0, 0]; p[c.ax] = c.at;
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
      p[c.u] = lo[c.u] + (x + 0.5) * PX; p[c.v] = lo[c.v] + (c.h - y - 0.5) * PX;
      const s = ts.map((t) => sample(t, p)[0]);
      for (let k = 0; k < 3; k++) val[(y * c.w + x) * 3 + k] = s[Math.min(k, s.length - 1)];
    }
    const sorted = Float32Array.from({ length: c.w * c.h }, (_, i) => Math.max(val[i * 3], val[i * 3 + 1], val[i * 3 + 2])).sort();
    const top = sorted[Math.floor(sorted.length * 0.995)] || 1; gains.push(`${g} white=${top.toPrecision(3)}`);
    const ox = (gi % cols) * (c.w + gap), oy = Math.floor(gi / cols) * (c.h + gap);
    const put = (x, y, rgb) => { if (x >= 0 && y >= 0 && x < c.w && y < c.h) img.set(rgb, ((oy + y) * W + ox + x) * 3); };
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) put(x, y, [0, 1, 2].map((k) => Math.round(255 * Math.min(1, val[(y * c.w + x) * 3 + k] / top) ** (1 / 2.2))));
    for (const [a, b] of c.segs) {
      const x0 = (a[0] - lo[c.u]) / PX, y0 = c.h - (a[1] - lo[c.v]) / PX, x1 = (b[0] - lo[c.u]) / PX, y1 = c.h - (b[1] - lo[c.v]) / PX;
      const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) + 1;
      for (let i = 0; i <= n; i++) put(Math.floor(x0 + (x1 - x0) * i / n), Math.floor(y0 + (y1 - y0) * i / n), [70, 200, 255]);
    }
  });
  png(`${out}-${name}.png`, W, H, img);
  console.log(`${out}-${name}.png  ${W}x${H}, panels ${gains.join(', ')}`);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
panels(cut(2, 150), 'desk-height', 4);
panels(cut(2, 450), 'eye-height', 4);
panels(cut(0, 0), 'x0', 2);
panels(cut(1, -600), 'shelves', 4);   // across the room, through the first case

// ---------------------------------------------------------------- the table
const UP = [0, 0, 1], DOWN = [0, 0, -1], BACK = [0, -1, 0], RIGHT = [1, 0, 0], IN = [-1, 0, 0];
const places = [
  ['desk centre', [0, -20, 1], UP], ['desk front edge', [0, -505, 1], UP], ['desk far edge (window)', [0, 460, 1], UP],
  ['wall beside Karl', [-1230, 1298, 650], BACK], ['wall beside Zita', [1230, 1298, 650], BACK],
  ['left wall middle', [-1418, -1400, 600], RIGHT],
  ['case shelf 1 (spines, bottom)', [1322, -600, 200], IN], ['case shelf 2', [1322, -600, 575], IN], ['case shelf 3', [1322, -600, 970], IN], ['case shelf 4 (top)', [1322, -600, 1330], IN],
  ['floor under the desk', [0, -20, -748], UP], ['floor behind the reader', [0, -2500, -748], UP],
  ['100 mm over the desk', [0, -20, 100], UP], ['100 mm under the desk top', [0, -20, -230], UP],
];
const f3 = (x) => x.toFixed(4).padStart(8);
console.log(`\nirradiance/pi (grid ${J.n.join('x')}, ${bad} non-finite)\n${'place'.padEnd(32)}   sky r    sky g    sky b    sky Y  sconces    lamps     fill`);
for (const [name, p, n] of places) { const v = lookup(p, n); console.log(name.padEnd(32) + [v[0], v[1], v[2], lum(v[0], v[1], v[2]), v[3], v[4], v[5]].map(f3).join(' ')); }

// ---------------------------------------------------------------- leaks: the lookup against the light at the point itself
if (bin) {
  const pts = [['desk top', [0, -20, 1], UP], ['under the desk top', [0, -20, -131], DOWN], ['under desk, side', [600, 200, -131], DOWN]];
  for (const [i, z] of [425, 824, 1176].entries()) for (const y of [-300, -600]) pts.push([`board ${i + 1} top y${y}`, [1310, y, z + 0.5], UP], [`board ${i + 1} underside y${y}`, [1310, y, z - 20.5], DOWN]);
  pts.push(['left wall', [-1418, -1400, 600], RIGHT], ['wall beside window', [-800, 1298, 450], BACK], ['ceiling over desk', [0, 0, 1918], DOWN]);
  const at = pts.map(([, p, n]) => p.map((v, k) => v + n[k] * 1.5).join(',')).join(';');
  const ref = execFileSync(bin, [dir, '--probe', at], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  console.log(`\n${'lookup / at the point'.padEnd(28)}        sky            sconces            lamps             fill`);
  pts.forEach(([name, , n], i) => {
    const v = lookup(pts[i][1], n), r = [0, 1, 2, 3, 4, 5].map((t) => evalSH(ref[i].slice(t * 4, t * 4 + 4), n));
    const pair = [[lum(v[0], v[1], v[2]), lum(r[0], r[1], r[2])], [v[3], r[3]], [v[4], r[4]], [v[5], r[5]]];
    console.log(name.padEnd(28) + pair.map(([a, b]) => `${a.toFixed(4)}/${b.toFixed(4)}`.padStart(17)).join(' '));
  });
}
