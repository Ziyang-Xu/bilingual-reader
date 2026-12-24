// The shadow on the desk of a thing made of a few convex solids that move (a box and its lid, an hourglass turned over): each solid's corners
// are thrown along the light onto the desk (the room's light, a direction; the lamp's, a point), the outline about them found here, and how
// far a pixel is from that outline worked out there: soft past what throws it, darkest where the thing stands. In the thing's own mm.
import * as THREE from './vendor/three.module.js';
import { lampShare } from './pbr_mat.js?v=1798115315';

// the outline about some points, counter-clockwise
export function hull(pts) {
  const p = pts.map(([x, y]) => [x, y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const side = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && side(h[h.length - 2], h[h.length - 1], q) <= 1e-6) h.pop(); h.push(q); } h.pop(); return h; };
  return p.length < 3 ? p : [...half(p), ...half([...p].reverse())];
}
// (no more than n corners: those that say least left out)
function fewer(h, n) {
  h = [...h];
  while (h.length > n) {
    let at = 0, least = Infinity;
    h.forEach((b, i) => { const a = h[(i + h.length - 1) % h.length], c = h[(i + 1) % h.length], s = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); if (s < least) { least = s; at = i; } });
    h.splice(at, 1);
  }
  return h;
}

// solids: how many there are, N: the sides an outline may have (more for what is round and stands near its shadow). -> { mesh, set([{ pts: [Vector3], faint: how much of the light it takes, glass (1: all) }], foot, room, lamp) }
export function makeSolidShadow(kit, solids, N = 8) {
  // (an outline: of each side the way out of it and how far out it lies)
  const outline = (n = N * solids) => ({ value: Array.from({ length: n }, () => new THREE.Vector3(0, 0, 1e6)) });
  const u = { byRoom: outline(), byLamp: outline(), foot: outline(N), high: { value: Array.from({ length: solids }, () => new THREE.Vector3()) }, ...kit.LU };
  const m = kit.own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: u,
    vertexShader: 'varying vec2 vL; varying vec3 vW; void main() { vL = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 byRoom[${N * solids}], byLamp[${N * solids}], foot[${N}]; uniform vec3 high[${solids}]; varying vec2 vL; varying vec3 vW;
      ${lampShare()}
      void main() {
        float k = lampShare(vW), f = -1e9, room = 0.0, lamp = 0.0;
        for (int i = 0; i < ${N}; i++) f = max(f, dot(foot[i].xy, vL) - foot[i].z);
        for (int s = 0; s < ${solids}; s++) {
          if (high[s].y <= 0.0) continue;
          float a = -1e9, b = -1e9;
          for (int i = 0; i < ${N}; i++) { vec3 r = byRoom[s * ${N} + i], l = byLamp[s * ${N} + i]; a = max(a, dot(r.xy, vL) - r.z); b = max(b, dot(l.xy, vL) - l.z); }
          // (the farther from its foot, the higher what throws it there: no softer than from its top)
          float far = min(max(f, high[s].x), high[s].y), w = 0.8 + 0.06 * far, v = 0.8 + 0.085 * far;
          room = max(room, (1.0 - smoothstep(-w, w, a)) * (1.0 - 0.3 * far / (far + 90.0)) * high[s].z);
          lamp = max(lamp, (1.0 - smoothstep(-v, v, b)) * (1.0 - 0.25 * far / (far + 90.0)) * high[s].z);
        }
        float d = 1.0 - (1.0 - lamp * k) * (1.0 - room * 0.78 * (1.0 - k));
        d = max(d, 0.62 * (1.0 - smoothstep(-1.5, 4.5, f)));
        if (roomOrg.w > 0.0) { vec2 q = (vW.xy - roomOrg.xy) * roomOrg.w; d *= (1.0 - smoothstep(477.0, 480.0, abs(q.y))) * (1.0 - smoothstep(917.0, 920.0, abs(q.x))); }
        if (d < 0.004) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, d);
      }`,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
  const geo = new THREE.PlaneGeometry(1, 1), mesh = new THREE.Mesh(geo, m);
  mesh.frustumCulled = false; mesh.renderOrder = -6; mesh.userData.isShadow = true;
  const fill = (to, at, h) => {
    h = fewer(h, N);
    for (let i = 0; i < N; i++) {
      const a = h[i % h.length], b = h[(i + 1) % h.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (b[1] - a[1]) / l, y = (a[0] - b[0]) / l;
      to[at + i].set(x, y, x * a[0] + y * a[1]);
    }
  };
  function set(list, foot, room, lamp) {
    const all = [...foot];
    if (foot.length) fill(u.foot.value, 0, hull(foot)); else for (const v of u.foot.value) v.set(0, 0, -1e6);   // (nothing standing on the desk)
    for (let s = 0; s < solids; s++) {
      const it = list[s];
      if (!it) { u.high.value[s].set(0, 0, 0); continue; }
      const byRoom = it.pts.map((p) => [p.x - room.x / room.z * Math.max(0, p.z), p.y - room.y / room.z * Math.max(0, p.z)]);
      const byLamp = !lamp || lamp.z < 20 ? byRoom : it.pts.map((p) => { const k = lamp.z / (lamp.z - Math.min(Math.max(0, p.z), lamp.z * .62)); return [lamp.x + (p.x - lamp.x) * k, lamp.y + (p.y - lamp.y) * k]; });
      fill(u.byRoom.value, s * N, hull(byRoom)); fill(u.byLamp.value, s * N, hull(byLamp));
      const zs = it.pts.map((p) => Math.max(0, p.z));
      u.high.value[s].set(Math.min(...zs), Math.max(.1, ...zs), it.faint ?? 1);
      all.push(...byRoom, ...byLamp);
    }
    const x0 = Math.min(...all.map((q) => q[0])) - 30, x1 = Math.max(...all.map((q) => q[0])) + 30, y0 = Math.min(...all.map((q) => q[1])) - 30, y1 = Math.max(...all.map((q) => q[1])) + 30;
    geo.attributes.position.array.set([x0, y1, .2, x1, y1, .2, x0, y0, .2, x1, y0, .2]);
    geo.attributes.position.needsUpdate = true;
  }
  return { mesh, set };
}
