// The study's light as it was traced through the room once, offline (tools/bake: export.mjs walks the
// scene, bake.cpp follows the light about it) and looked up here in 3D textures, in place of the
// analytic guesses of room.js. A grid of probes over the room (mm: X right, Y toward the window, Z up
// off the desk, as chamber.js's), each the incoming light of four groups as spherical harmonics of
// order 1 (a mean and a direction): the window's pane (white, radiance 1: three textures, the red,
// green, blue, for the bounce takes the wood's and the paper's colours), the wall candles, the brass
// picture lamps over the cases, and the fill (a uniform light off the ceiling and the wall behind the
// reader: the room's ambient light with its occlusion and bounce). The last three one texture each,
// one colour (the light's own is the shader's).
//
// Each texel: (R0, R1x, R1y, R1z) with R0 the mean of the radiance about the probe (a plain radiance
// of L everywhere is R0 = L) and R1 its direction vector, both scaled so that irradiance/pi for a
// normal n is read off them (irrEval). Strength of each light as baked: the pane radiance 1 (a point
// seeing the whole sky has 1); a candle or a lamp such that a surface square to it 1 m away has
// irradiance 1 (so irradiance/pi 0.318); the fill radiance 1 (ceiling and back wall). room.json has
// them in "lights".
//
// GLSL (add IRR_GLSL to a shader; THREE needs `precision highp sampler3D`, it is in the string):
//   vec3 irrSky(vec3 mm, vec3 n)   irradiance/pi from the window's pane, red green blue
// mm: the point in room mm (world: (p - roomOrg.xyz) * roomOrg.w as room.js has it), n: its normal.
// Both are 0 while irrOn is 0. The lookup is pushed 0.6 cell along n, off the surface and out of
// what is behind it.
// JS: irrUniforms (one object of {value}, to be spread into a material's uniforms, shared), loadIrradiance(key)
// (a promise, true if the bake of this room's key is there and loaded), irrKey(shelf, ROOM) (the key
// that tells a stale bake: a hash of the number of cases, their places and ROOM).
import * as THREE from './vendor/three.module.js';

const dummy = () => {
  const t = new THREE.Data3DTexture(new Uint16Array(4), 1, 1, 1);
  t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
};
export const irrUniforms = {
  irrT0: { value: dummy() }, irrT1: { value: dummy() }, irrT2: { value: dummy() },
  irrT3: { value: dummy() }, irrT4: { value: dummy() }, irrT5: { value: dummy() },
  irrOrg: { value: new THREE.Vector4(0, 0, 0, 0) },     // (the grid's low corner, mm)
  irrInv: { value: new THREE.Vector3(1, 1, 1) },        // (1 / the grid's size, mm, each way)
  irrOn: { value: 0 },
  // (the flats: what falls on the walls, wainscot, floor, ceiling and window board, a texel each few mm (bake.cpp, traceFlats);
  // irrFl: where each is in the picture, u v = xy + mm along it * zw)
  irrFlat: { value: (() => { const t = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true; return t; })() },
  irrFl: { value: Array.from({ length: 7 }, () => new THREE.Vector4()) },
  irrFlOn: { value: 0 },
  irrMix: { value: new THREE.Vector4(.92, .53, 17, 1) },
  irrUp: { value: 0 },                                  // (how far up from the page to the study: the lamp's pool, room.js)
  irrEye: { value: 0 },                                 // (room.js: how far the eye has taken to the dimness of the cases)
};
const FLATS = ['front', 'left', 'frontDado', 'leftDado', 'floor', 'ceil', 'sill'];
export const irrInfo = { key: null, size: null, cell: null, lights: null };

export const IRR_GLSL = `
precision highp sampler3D;
uniform sampler3D irrT0, irrT1, irrT2, irrT3, irrT4, irrT5;
uniform vec4 irrOrg; uniform vec3 irrInv; uniform float irrOn;
// irradiance/pi of a probe's (R0, R1) at normal n, never negative (Geomerics': R1 reaches half of R0 at most for a light all
// on one side; the formula keeps a direction's share smooth and positive: exact for a uniform light, 1 on a lit side, a little over)
float irrEval(vec4 s, vec3 n) {
  float r0 = max(s.x, 1e-6), l = length(s.yzw);
  float k = min(l / r0, 1.0);
  float q = 0.5 + 0.5 * dot(s.yzw / max(l, 1e-6), n);
  float p = 1.0 + 2.0 * k, a = (1.0 - k) / (1.0 + k);
  return r0 * (a + (1.0 - a) * (p + 1.0) * pow(max(q, 1e-4), p));
}
vec3 irrAt(vec3 mm, vec3 n) {
  vec3 cell = 1.0 / (irrInv * vec3(textureSize(irrT0, 0)));
  return (mm + n * (0.6 * length(cell * n)) - irrOrg.xyz) * irrInv;
}
vec3 irrSky(vec3 mm, vec3 n) {
  if (irrOn < 0.5) return vec3(0.0);
  vec3 uvw = irrAt(mm, n);
  return vec3(irrEval(texture(irrT0, uvw), n), irrEval(texture(irrT1, uvw), n), irrEval(texture(irrT2, uvw), n));
}
`;

// a short hash of the room as it was baked: ROOM, the number of cases, each one's place (mm) and size,
// how many shelves (not their heights to the mm, which a new book may shift a little, nor what is on them)
export function irrKey(shelf, ROOM) {
  const o = shelf.mm(0, 0, 0), S = shelf.S, r = (x) => Math.round(x * 2) / 2;
  const caseG = shelf.grp.children[0], parts = [JSON.stringify(ROOM), shelf.bays, shelf.layout?.widths?.map(r), shelf.layout?.shelves, shelf.layout?.bays];
  for (let k = 0; k < shelf.bays; k++) {
    const bay = caseG.children[k], at = bay.children[0]?.children[0]?.matrix.elements ?? [], off = bay.matrix.elements;
    parts.push([(at[12] - o.x) / S + off[12] / S, (at[13] - o.y) / S + off[13] / S, (at[14] - o.z) / S + off[14] / S].map(r));
  }
  const s = JSON.stringify(parts);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// the bake of this key (web/assets/bake/room.json, room.bin: the six textures one after another, half
// floats, RGBA, x fastest); irrOn 1 when it is there, 0 when it is missing or of another room
let loading = null, loadedFor = null;
export function loadIrradiance(key, base = 'assets/bake/') {
  if (loadedFor === key && irrUniforms.irrOn.value) return Promise.resolve(true);
  if (loading) return loading.then(() => loadIrradiance(key, base));
  irrUniforms.irrOn.value = 0;
  return (loading = (async () => {
    try {
      const jr = await fetch(base + 'room.json', { cache: 'no-cache' });
      if (!jr.ok) return false;
      const j = await jr.json();
      if (!j || (key != null && j.key !== key)) { irrInfo.key = j?.key ?? null; console.warn(`irradiance: baked for room ${j?.key}, this one is ${key}: the plain light instead (tools/bake/bake.sh)`); return false; }
      const br = await fetch(base + 'room.bin', { cache: 'no-cache' });
      if (!br.ok) return false;
      const buf = await br.arrayBuffer(), [nx, ny, nz] = j.n, texels = nx * ny * nz * 4;
      if (buf.byteLength < texels * 2 * 6) return false;
      for (let i = 0; i < 6; i++) {
        const t = new THREE.Data3DTexture(new Uint16Array(buf, i * texels * 2, texels), nx, ny, nz);
        t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter;
        t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true;
        const u = irrUniforms['irrT' + i], old = u.value; u.value = t; old?.dispose?.();
      }
      irrUniforms.irrFlOn.value = 0;
      if (j.flat) {
        const fr = await fetch(base + 'flat.bin', { cache: 'no-cache' }), fb = fr.ok ? await fr.arrayBuffer() : null;
        if (fb?.byteLength === j.flat.w * j.flat.h * 8) {
          const t = new THREE.DataTexture(new Uint16Array(fb), j.flat.w, j.flat.h, THREE.RGBAFormat, THREE.HalfFloatType);
          t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
          irrUniforms.irrFlat.value.dispose(); irrUniforms.irrFlat.value = t;
          FLATS.forEach((k, i) => irrUniforms.irrFl.value[i].set(...j.flat.at[k]));
          irrUniforms.irrFlOn.value = 1;
        }
      }
      irrUniforms.irrOrg.value.set(j.org[0], j.org[1], j.org[2], 0);
      irrUniforms.irrInv.value.set(1 / (nx * j.cell[0]), 1 / (ny * j.cell[1]), 1 / (nz * j.cell[2]));
      Object.assign(irrInfo, { key: j.key, size: j.n, cell: j.cell, lights: j.lights, org: j.org });
      irrUniforms.irrOn.value = 1; loadedFor = j.key;
      return true;
    } catch (e) { console.warn('irradiance', e); return false; }
    finally { loading = null; }
  })());
}
