// Lightweight zero-dependency binary glTF 2.0 (.glb) mesh loader for Three.js study props.
// Parses named Blender-sculpted submeshes (POSITION, NORMAL, TEXCOORD_0, indices + node TRS/matrix)
// so high-poly .glb assets bind directly to the study room's native litMat() sunlight/lamp/candle/IBL shader.
import * as THREE from './vendor/three.module.js';

const COMP_TYPE = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const TYPE_LEN = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const cache = new Map();

function readAccessor(gltf, bin, idx) {
  const acc = gltf.accessors[idx];
  const bv = gltf.bufferViews[acc.bufferView];
  const Ctor = COMP_TYPE[acc.componentType];
  const nComp = TYPE_LEN[acc.type];
  const count = acc.count;
  const baseOff = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = bv.byteStride || 0;
  const elemBytes = Ctor.BYTES_PER_ELEMENT;
  const packedBytes = nComp * elemBytes;

  if (!stride || stride === packedBytes) {
    // Fast copy so BufferAttribute owns aligned memory safely
    const out = new Ctor(count * nComp);
    const view = new Uint8Array(bin.buffer, bin.byteOffset + baseOff, count * packedBytes);
    new Uint8Array(out.buffer).set(view);
    return { array: out, itemSize: nComp, normalized: !!acc.normalized };
  }
  // De-interleave strided bufferView
  const out = new Ctor(count * nComp);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < count; i++) {
    const off = baseOff + i * stride;
    for (let c = 0; c < nComp; c++) {
      const p = off + c * elemBytes;
      let v = 0;
      if (acc.componentType === 5126) v = dv.getFloat32(p, true);
      else if (acc.componentType === 5123) v = dv.getUint16(p, true);
      else if (acc.componentType === 5125) v = dv.getUint32(p, true);
      else if (acc.componentType === 5122) v = dv.getInt16(p, true);
      else if (acc.componentType === 5121) v = dv.getUint8(p);
      else if (acc.componentType === 5120) v = dv.getInt8(p);
      out[i * nComp + c] = v;
    }
  }
  return { array: out, itemSize: nComp, normalized: !!acc.normalized };
}

function nodeLocalMatrix(node) {
  const m = new THREE.Matrix4();
  if (node.matrix) {
    m.fromArray(node.matrix);
    return m;
  }
  const t = node.translation ? new THREE.Vector3(...node.translation) : new THREE.Vector3();
  const q = node.rotation ? new THREE.Quaternion(...node.rotation) : new THREE.Quaternion();
  const s = node.scale ? new THREE.Vector3(...node.scale) : new THREE.Vector3(1, 1, 1);
  return m.compose(t, q, s);
}

export function parseGLB(buffer) {
  const dv = new DataView(buffer);
  if (dv.byteLength < 20 || dv.getUint32(0, true) !== 0x46546C67) {
    throw new Error('Invalid GLB header');
  }
  let off = 12, gltf = null, bin = null;
  while (off + 8 <= dv.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    off += 8;
    if (type === 0x4E4F534A) {
      gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, off, len)));
    } else if (type === 0x004E4942) {
      bin = new Uint8Array(buffer, off, len);
    }
    off += (len + 3) & ~3;
  }
  if (!gltf || !bin) throw new Error('Incomplete GLB chunks');

  const parts = [];
  const byName = new Map();

  const visit = (nodeIdx, parentM) => {
    const node = gltf.nodes?.[nodeIdx];
    if (!node) return;
    const worldM = parentM.clone().multiply(nodeLocalMatrix(node));
    if (typeof node.mesh === 'number') {
      const meshDef = gltf.meshes[node.mesh];
      const baseName = node.name || meshDef.name || `mesh_${node.mesh}`;
      for (const prim of meshDef.primitives || []) {
        const geo = new THREE.BufferGeometry();
        const attrs = prim.attributes || {};
        if (attrs.POSITION !== undefined) {
          const a = readAccessor(gltf, bin, attrs.POSITION);
          geo.setAttribute('position', new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
        }
        if (attrs.NORMAL !== undefined) {
          const a = readAccessor(gltf, bin, attrs.NORMAL);
          geo.setAttribute('normal', new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
        }
        if (attrs.TEXCOORD_0 !== undefined) {
          const a = readAccessor(gltf, bin, attrs.TEXCOORD_0);
          geo.setAttribute('uv', new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
        }
        // (vertex colours, a second uv and a direction, as the conure's feathers carry them)
        for (const [from, to] of [['COLOR_0', 'acol'], ['TEXCOORD_1', 'auv2'], ['_DIR', 'adir']]) {
          if (attrs[from] === undefined) continue;
          const a = readAccessor(gltf, bin, attrs[from]);
          geo.setAttribute(to, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
        }
        if (prim.indices !== undefined) {
          const idx = readAccessor(gltf, bin, prim.indices);
          geo.setIndex(new THREE.BufferAttribute(idx.array, 1));
        }
        if (!worldM.equals(IDENTITY)) geo.applyMatrix4(worldM);
        if (!geo.attributes.normal) geo.computeVertexNormals();
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
        const rec = { name: baseName, geo };
        parts.push(rec);
        if (!byName.has(baseName)) byName.set(baseName, []);
        byName.get(baseName).push(geo);
      }
    }
    for (const ch of node.children || []) visit(ch, worldM);
  };

  const IDENTITY = new THREE.Matrix4();
  const sceneIdx = gltf.scene ?? 0;
  const roots = gltf.scenes?.[sceneIdx]?.nodes || (gltf.nodes ? gltf.nodes.map((_, i) => i) : []);
  for (const r of roots) visit(r, IDENTITY);
  return { parts, byName };
}

export function loadGLB(url) {
  if (!cache.has(url)) {
    const p = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`GLB HTTP ${res.status}: ${url}`);
        return res.arrayBuffer();
      })
      .then(parseGLB)
      .catch((err) => {
        cache.delete(url);
        throw err;
      });
    cache.set(url, p);
  }
  return cache.get(url);
}
