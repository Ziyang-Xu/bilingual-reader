// Shapes shared by the study's woodwork (shelf.js, chamber.js): planks grown once, mouldings swept
// along paths, quads gathered into one geometry.
import * as THREE from './vendor/three.module.js';
import { woodCanvas } from './room.js?v=1796980000';

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ------------------------------------------------------------------ mouldings
// the planks they are cut from, each grown once (room.js) and kept
const planks = new Map();
export const plankOf = (w, h, base, seed, vertical) => {
  const key = [w, h, base, seed, vertical].join('|');
  if (!planks.has(key)) planks.set(key, woodCanvas(w, h, base, seed, { along: vertical ? 'h' : 'w' }));
  return planks.get(key);
};
// a moulding's profile, [out, up] mm: its points, a 0 marking an arris (the light turning sharp at
// the point before it) and curves between: round (an ovolo's quarter), hollow (a cavetto's), ogee
// (an S, level at both ends), bead (a half round standing out r), hump (standing up r)
export const curve = (a, b, f, n = 8) => Array.from({ length: n }, (_, i) => f(a, b, (i + 1) / n));
export const round = (a, b) => curve(a, b, (a, b, t) => [a[0] + (b[0] - a[0]) * Math.sin(t * Math.PI / 2), a[1] + (b[1] - a[1]) * (1 - Math.cos(t * Math.PI / 2))]);
export const hollow = (a, b) => curve(a, b, (a, b, t) => [a[0] + (b[0] - a[0]) * (1 - Math.cos(t * Math.PI / 2)), a[1] + (b[1] - a[1]) * Math.sin(t * Math.PI / 2)]);
export const ogee = (a, b) => curve(a, b, (a, b, t) => [a[0] + (b[0] - a[0]) * (0.5 - 0.5 * Math.cos(t * Math.PI)), a[1] + (b[1] - a[1]) * t], 12);
export const bead = (a, b, r) => curve(a, b, (a, b, t) => [a[0] + r * Math.sin(t * Math.PI), a[1] + (b[1] - a[1]) * (0.5 - 0.5 * Math.cos(t * Math.PI))], 10);
export const hump = (a, b, r) => curve(a, b, (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + r * Math.sin(t * Math.PI)], 10);   // (a bead standing up)
export function profile(...parts) {
  const out = [];
  for (const p of parts) {
    if (p === 0) out.push(out[out.length - 1]);
    else if (typeof p[0] === 'number') out.push(p);
    else out.push(...p);
  }
  return out;
}
export const arcsOf = (pr) => pr.reduce((a, p, i) => (a.push(i ? a[i - 1] + Math.hypot(p[0] - pr[i - 1][0], p[1] - pr[i - 1][1]) : 0), a), []);
// the profile swept along a path in a plane, mitred at its corners, out to the path's right as walked;
// at(x, y, out, up, m): where a point of it is (m: the mitre there). u along it, v across it once
export function moulding(path, pr, at, { closed = false, uvL = 600 } = {}) {
  const N = path.length, arcs = arcsOf(pr), total = arcs[arcs.length - 1] || 1;
  const side = (i) => { const [ax, ay] = path[i], [bx, by] = path[(i + 1) % N], l = Math.hypot(bx - ax, by - ay) || 1; return [(by - ay) / l, -(bx - ax) / l]; };
  const mitre = (i) => {
    const a = closed || i > 0 ? side((i - 1 + N) % N) : null, b = closed || i < N - 1 ? side(i) : null;
    if (!a || !b) return a || b;
    const k = 1 + a[0] * b[0] + a[1] * b[1];
    return [(a[0] + b[0]) / k, (a[1] + b[1]) / k];
  };
  const P = [], U = [], I = [];
  let along = 0;
  for (let s = 0; s < (closed ? N : N - 1); s++) {
    const a = path[s], b = path[(s + 1) % N], ma = mitre(s), mb = mitre((s + 1) % N), len = Math.hypot(b[0] - a[0], b[1] - a[1]), base = P.length / 3;
    pr.forEach(([o, h], k) => { P.push(...at(a[0], a[1], o, h, ma), ...at(b[0], b[1], o, h, mb)); U.push(along / uvL, arcs[k] / total, (along + len) / uvL, arcs[k] / total); });
    for (let k = 0; k < pr.length - 1; k++) {
      if (arcs[k + 1] === arcs[k]) continue;
      const q = base + 2 * k;
      I.push(q, q + 1, q + 3, q, q + 3, q + 2);
    }
    along += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I); g.computeVertexNormals();
  return g;
}
// round a case's front and sides, its profile standing out of them
export const planAt = (x, y, o, h, m) => [x + o * m[0], y + o * m[1], h];
// a picture of what a moulding is cut from, darkened in its hollows (where the room's light does not
// reach round), laid along v as the profile runs
export function hollowed(src, pr, deep = 0.2) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0);
  const arcs = arcsOf(pr), total = arcs[arcs.length - 1] || 1;
  const at = (s) => { s = clamp(s, 0, total); let i = 1; while (i < arcs.length - 1 && arcs[i] < s) i++; const t = arcs[i] > arcs[i - 1] ? (s - arcs[i - 1]) / (arcs[i] - arcs[i - 1]) : 0; return [0, 1].map((k) => pr[i - 1][k] + (pr[i][k] - pr[i - 1][k]) * t); };
  for (let j = 0; j < c.height; j++) {
    const s = (j + 0.5) / c.height * total, o = at(s)[0], dk = clamp((Math.max(at(s - 2)[0], at(s - 4)[0]) + Math.max(at(s + 2)[0], at(s + 4)[0])) / 2 - o, 0, 3) * deep;
    if (dk > 0.01) { x.fillStyle = `rgba(8,3,1,${Math.min(0.62, dk)})`; x.fillRect(0, j, c.width, 1); }
  }
  return c;
}

// ------------------------------------------------------------------ geometry
// quads gathered into one geometry (a face each: its corners round it, and where they are on its
// picture)
export function Quads() {
  const P = [], U = [], I = [];
  return {
    add(p, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const n = P.length / 3;
      for (let i = 0; i < 4; i++) { P.push(...p[i]); U.push(...uv[i]); }
      I.push(n, n + 1, n + 2, n, n + 2, n + 3);
      return this;
    },
    // a box x0..x1, y0..y1, z0..z1; faces picked by name: x0 x1 y0 y1 z0 z1; uv(face) -> its corners'
    box([x0, x1], [y0, y1], [z0, z1], faces = ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'], uv) {
      const F = {
        x0: [[x0, y1, z1], [x0, y0, z1], [x0, y0, z0], [x0, y1, z0]],
        x1: [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]],
        y0: [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]],
        y1: [[x1, y1, z1], [x0, y1, z1], [x0, y1, z0], [x1, y1, z0]],
        z0: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
        z1: [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]],
      };
      for (const f of faces) this.add(F[f], uv?.(f, F[f]));
      return this;
    },
    grid(nu, nv, at) {                                   // at(i, j) -> [p, uv], (nu + 1) x (nv + 1)
      const n = P.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const [p, uv] = at(i, j); P.push(...p); U.push(...uv); }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = n + j * (nu + 1) + i, b = a + nu + 1;
        I.push(a, a + 1, b + 1, a, b + 1, b);
      }
      return this;
    },
    geo() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setIndex(I); g.computeVertexNormals();
      return g;
    },
  };
}
