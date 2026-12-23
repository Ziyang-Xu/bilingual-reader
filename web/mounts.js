// The lock plates of the cases' cupboards: a Rococo keyhole escutcheon of gilt bronze, 18th century (Metropolitan Museum of
// Art 07.225.510.373a), and the ceiling's rose, plaster, from a house of Boston, each from its photograph
// (tools/study_assets/build_ironwork.py). Without their files, null: brass knobs, a plain turned rose, a plain cove.
import * as THREE from './vendor/three.module.js';

let plate = null, rose = null, cove = null;
const FACE = /[?&]face=/.test(location.search);          // (the pages' photographer, faces.py: no study)
const pic = async (n) => { const r = await fetch(n); if (!r.ok) throw new Error(n); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none' }); };
const plateGot = FACE ? null : (async () => {
  try {
    const at = 'assets/iron/escutcheon';
    const [shape, face, shadow] = await Promise.all([fetch(at + '.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('escutcheon.json')))), pic(at + '.png'), pic(at + '_shadow.png')]);
    plate = { ...shape, face, shadow };
  } catch (e) { console.warn('mounts', e.message); }
})();
const roseGot = FACE ? null : pic('assets/iron/rose.jpg').then((b) => { rose = b; }, (e) => console.warn('mounts', e.message));
const coveGot = FACE ? null : pic('assets/iron/cove.jpg').then((b) => { cove = b; }, (e) => console.warn('mounts', e.message));
export const mountsReady = Promise.all([plateGot, roseGot, coveGot]);
export const roseFace = () => rose;                      // (its picture: to a tenth beyond its ring, lit from its left)
export const coveRelief = () => cove;                    // (the cornice's scrolls and flowers, build_cove.py: half a period, turned over for the other half)
export const lockPlate = () => plate;

// w wide (mm), its middle at (x, z), its back on the plane y (it stands out of it, toward -y): { face, shadow } geometries
export function lockPlateGeo({ nx, ny, ratio, pad, z }, w, x, y, zAt) {
  const h = w / ratio, g = new THREE.PlaneGeometry(w, h, nx, ny), P = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < P.count; i++) P.setZ(i, .3 + z[i] * w);
  for (let i = 0; i < P.count; i++) uv.setY(i, 1 - uv.getY(i));     // (the pictures are laid head first)
  // (its back and what is open in it lie on the wood: those squares are left out)
  const ix = g.index.array, keep = [];
  for (let i = 0; i < ix.length; i += 3) if (z[ix[i]] + z[ix[i + 1]] + z[ix[i + 2]] > .001) keep.push(ix[i], ix[i + 1], ix[i + 2]);
  g.setIndex(keep); g.computeVertexNormals();
  const stand = (q) => q.rotateX(Math.PI / 2).translate(x, y, zAt);
  const p = pad * w, s = new THREE.PlaneGeometry(w + 2 * p, h + 2 * p).translate(w * .02, -w * .035, .15), U = s.attributes.uv;
  for (let i = 0; i < U.count; i++) U.setY(i, 1 - U.getY(i));
  return { face: stand(g), shadow: stand(s) };
}
