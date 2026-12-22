// The landscapes' gilt frame, carved with C-scrolls and flowers, French, in the Regency style of Louis XV (Metropolitan
// Museum of Art 1975.1.2247), from its photograph (tools/study_assets/build_frame.py): one half of one side, from a corner
// to the flower at its middle. A frame of any shape is made of it, nothing drawn out by more than a tenth: mitred at the
// corners, turned about at each flower, and where a side is longer than the real one, turned about again between two
// scrolls and so run on to another flower. Without its files, null: the frames chamber.js turns itself.
import * as THREE from './vendor/three.module.js';

let shape = null;
export const frameReady = fetch('assets/iron/frame.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('frame.json')))).then((j) => { shape = j; }, (e) => console.warn('frame', e.message));
export const hasFrame = () => !!shape;
export const FRAME_TEX = 'assets/iron/frame.webp', FRAME_NOR = 'assets/iron/frame_n.jpg';

const MM = .27;                                          // (mm to a px of the photograph: a rail of 78)
const KEEP = 440;                                        // (px from the corner: the corner's leaves, never stretched)
const TURNS = [910, 652];                                // (px from the corner: between two scrolls, where a side may turn about)
// how far it stands out of the wall (mm) at so many px in from the rail's outer edge: the back edge, the carved rail, its
// cove down to the plain hollow, the narrow carved band, the sight edge over the canvas
const SECTION = [[-48, 25], [-6, 29], [14, 34], [40, 35], [90, 30], [140, 23.5], [172, 20], [180, 20.6], [205, 18], [228, 19.4], [234, 18.8], [282, 15], [289.4, 11]];
const EDGE = null;                                       // (all of it one dark spot of the bole)
export const railMm = () => shape.rail * MM;

// the px along the half side at each turn, from the corner to the middle, for one of so many px
function way(len) {
  const mid = shape.w - shape.rise, ways = [[mid]];
  for (const a of TURNS) { ways.push([mid, a, mid]); for (const b of TURNS) ways.push([mid, a, mid, b, mid]); }
  const run = (w) => w.reduce((s, x, i) => s + Math.abs(x - (i ? w[i - 1] : KEEP)), 0);
  const off = (w) => Math.abs(Math.log(run(w) / (len - KEEP)));
  const best = ways.reduce((a, w) => (off(w) < off(a) ? w : a)), k = (len - KEEP) / run(best);
  let at = KEEP; const out = [[KEEP, KEEP]];
  best.forEach((x, i) => { at += Math.abs(x - (i ? best[i - 1] : KEEP)) * k; out.push([at, x]); });
  return out;                                            // ([px from the corner, px in the photograph], ...)
}
// about an opening pw by ph (mm), its middle at 0, its back on the plane y = 0, standing out toward -y; z up
export function frameGeo(pw, ph) {
  const { w, h, rail, rise } = shape, W = pw + 2 * rail * MM, H = ph + 2 * rail * MM;
  const pos = [], uv = [], idx = [];
  for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) for (const lying of [true, false]) {
    const cols = way((lying ? W : H) / 2 / MM), n = cols.length + 1, base = pos.length / 3;
    const put = (a, d, out, x, y) => {
      a *= MM; d *= MM;
      pos.push(sx * (W / 2 - (lying ? a : d)), -out, sz * (H / 2 - (lying ? d : a)));
      uv.push(...(y === EDGE ? [shape.dark[0] / w, shape.dark[1] / h] : [(x + rise) / w, (y + rise) / h]));
    };
    // (the edge the rail turns to the wall)
    const rows = [[0, 0, EDGE], [0, 29, EDGE], ...SECTION.map(([d, out]) => [d, out, d])];
    for (const [d, out, y] of rows) { put(d, d, out, Math.max(d, y || 0), y); for (const [a, x] of cols) put(a, d, out, x, y); }
    const flip = (sx * sz > 0) === lying;
    for (let r = 0; r + 1 < rows.length; r++) {
      if (r === 1) continue;                             // (the edge and the face do not join)
      for (let c = 0; c + 1 < n; c++) {
        const a = base + r * n + c, b = a + 1, e = a + n, f = e + 1;
        idx.push(...(flip ? [a, b, e, b, f, e] : [a, e, b, b, e, f]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
