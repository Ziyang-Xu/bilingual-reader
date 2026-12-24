// The desk lamp as a thing on the table (book.js's scene): a turned brass foot on a walnut plinth
// (beaded, its bell gadrooned), a stem with its collars, reeded above them, a curved arm with a
// scroll under it to the swivel behind the shade, an enamelled shade with a beaded brass rim and
// gilt lines, lit inside by its bulb, a pull chain under it. Built where lamp.js stands it (Lamp.rig()):
// back on the desk and off the window's left, its shade turned to its aim, never into the window as
// the reader shows it (so the camera finds it only as it rises off the table, and nothing of it is
// there to match at the handoff). It stands in the one place, whatever the camera does.
// World coordinates are three's: x the window's x, y its y turned up, z up off the pages. U: the
// scene's light uniforms, shared (lampS.w 1 when the lamp is lit).
import * as THREE from './vendor/three.module.js';
import { ROOM_GLSL } from './room.js?v=1798088355';

const W = ([x, y, z]) => new THREE.Vector3(x, -y, z);

const VS = `
varying vec3 vN, vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// brass, enamel, walnut and the reflector: lit by the room (a soft key from above left), the room
// mirrored in them (room.js); the brass mottled a little with age; with the lamp lit the room is dim,
// the undersides catch its light thrown back off the book, inside the shade is bright with the bulb,
// and the green of its cased glass glows about the mouth
const fsLamp = () => `
uniform vec3 col;
uniform float rough, metal, inner, glass, glow, reach, patina;
varying vec3 vN, vP;
${window.Lamp.GLSL}
${ROOM_GLSL}
float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float mottle(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 L = normalize(vec3(-0.35, -0.75, 0.56));
  float on = lampS.w, nl = max(dot(n, L), 0.0), age = patina * (0.7 * mottle(vP / 46.0) + 0.3 * mottle(vP / 13.0));
  vec3 base = col * mix(vec3(1.0), vec3(0.74, 0.68, 0.56), smoothstep(0.45, 0.95, age));
  float ro = rough * (1.0 + 0.7 * smoothstep(0.45, 0.95, age));
  vec3 room = mix(studyTint, lampK.w * roomTint * 0.6 + 0.4 * mix(vec3(1.0), studyTint, 0.7), on);
  vec3 c = base * (0.28 + 0.72 * nl) * (1.0 - metal) * room;
  vec3 f0 = mix(vec3(0.045), base, metal);
  c += polish(vP, n, f0, ro) * mix(1.0, 1.2, metal) * mix(1.0, 0.8, on * (1.0 - metal)) * mix(1.0, 2.6, glow);   // (glass: the window sharp in it)
  c += metal * base * (0.08 + 0.1 * nl) * room;                    // (the room's even light on it)
  vec3 v = toEye(vP);
  float nv = max(dot(n, v), 0.0);
  c += metal * base * pow(max(dot(reflect(-v, n), L), 0.0), mix(40.0, 8.0, ro)) * 0.55 * room;   // (a soft light drawn down it)
  c += on * base * lampTint * max(0.0, dot(n, normalize(vec3(0.75, 0.2, -0.65)))) * 0.22;
  vec3 b = vec3(lampS.x, -lampS.y, lampS.z);
  float d = length(vP - b) / reach;
  // (the light through the green: fullest where seen square through, thinning to dark at its turn,
  // brighter toward the mouth)
  if (glow > 0.5) c += on * vec3(0.016, 0.22, 0.115) * lampTint * (1.0 - smoothstep(0.2, 1.1, d)) * (0.22 + 0.95 * pow(nv, 1.6));
  if (inner > 0.5) {
    // (unlit: white enamel inside a bell, the room let in at its mouth and less and less toward the socket,
    // more on the side that faces the window; the sheen of the enamel over it)
    float in_ = clamp(dot(vP - b, vec3(lampD.x, -lampD.y, lampD.z)) / reach * 1.1 + 0.42, 0.0, 1.0);
    vec3 dim = col * (0.05 + 0.5 * in_ * in_) * (0.45 + 0.55 * nl + 0.75 * max(n.y, 0.0)) * room + polish(vP, n, vec3(0.05), 0.16) * (0.35 + 0.65 * in_);
    c = mix(dim, lampTint * col * mix(1.28, 0.82, clamp(d, 0.0, 1.0)), on);
  }
  if (glass > 0.5) c = mix(vec3(0.8, 0.78, 0.72) * (0.45 + 0.55 * nl), mix(vec3(1.0), lampTint, 0.35), on) + polish(vP, n, vec3(0.04), 0.1) * (1.0 - on);
  gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
}`;
// the soft dark under a thing standing on the table (the room's light cut off): round, or drawn
// out, and none of it into the window (there the reader shows none)
const AO_FS = `
uniform vec2 c; uniform vec2 rad; uniform float a; uniform vec2 view;
varying vec3 vN, vP;
void main() {
  vec2 p = vec2(vP.x, -vP.y);                       // (the window's px)
  float q = length((p - c) / rad);
  vec2 off = max(-p, p - view);                     // (how far outside the window)
  float al = a * exp(-q * q * 2.2) * smoothstep(6.0, 60.0, max(off.x, off.y));
  if (al < 0.003) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, al);
}`;

// The materials outlive the lamp built of them: a program is let go of with the last material that has it, so a lamp made anew (its shade turned
// to its aim as the page the reader has moves, the fill's) had its four shaders linked over again, 15-90 ms the first frame that drew it, which was
// a face of a crystal's cube; kept, only the geometry is made again.
let kept = null;
export function deskLamp(U, rig, shade, zt) {
  const build = window.Lamp.BUILD, u = rig.u * build, H = 950 * rig.u, S = rig.S, D = rig.D, Ux = rig.U;
  const grp = new THREE.Group(), FS = fsLamp();
  if (kept && (kept.U !== U || kept.FS !== FS)) { for (const m of [...kept.mats.values(), ...kept.ao, kept.glow]) m?.dispose(); kept.tex?.dispose(); kept = null; }
  kept ||= { U, FS, mats: new Map(), ao: [], glow: null, tex: null };
  const mat = (name, o) => {
    let m = kept.mats.get(name);
    if (!m) {
      m = new THREE.ShaderMaterial({
        uniforms: { ...U, col: { value: new THREE.Vector3(...o.col) }, rough: { value: o.rough ?? .3 }, metal: { value: o.metal || 0 },
          inner: { value: o.inner ? 1 : 0 }, glass: { value: o.glass ? 1 : 0 }, glow: { value: o.glow ? 1 : 0 }, reach: { value: 1 }, patina: { value: o.patina || 0 } },
        vertexShader: VS, fragmentShader: FS, side: o.side ?? THREE.FrontSide,
      });
      kept.mats.set(name, m);
    }
    m.uniforms.reach.value = o.reach || 1;                      // (the one thing of them the shade's size sets)
    return m;
  };
  const brass = mat('brass', { col: [0.82, 0.62, 0.33], rough: 0.24, metal: 1, patina: 1 });
  const dull = mat('dull', { col: [0.62, 0.47, 0.25], rough: 0.42, metal: 1, patina: 1 });
  const enamel = mat('enamel', { col: [0.035, 0.15, 0.1], rough: 0.08, glow: true, reach: shade.ru * 2.2 });
  const reflector = mat('reflector', { col: [0.88, 0.82, 0.68], inner: true, reach: shade.ru * 1.15, side: THREE.BackSide });
  const bulb = mat('bulb', { col: [0.9, 0.88, 0.82], glass: true });
  const walnut = mat('walnut', { col: [0.12, 0.068, 0.04], rough: 0.2 });
  const add = (geo, m, order = 0) => { const x = new THREE.Mesh(geo, m); x.frustumCulled = false; x.renderOrder = order; grp.add(x); return x; };
  // a turned piece: its profile [r, h] round an upright axis at c (window x, y), from height z0
  const turned = (profile, c, z0, m) => {
    const geo = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r * u, h * u)), 40);
    geo.rotateX(Math.PI / 2);
    geo.translate(c[0], -c[1], z0);
    return add(geo, m);
  };
  // the same, worked round into ribs (gadroons on the foot, reeds on the stem)
  const ribbed = (profile, c, z0, m, ribs, depth) => {
    const geo = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r * u, h * u)), ribs * 8);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), k = 1 + depth * (Math.abs(Math.sin(Math.atan2(x, z) * ribs / 2)) - 0.7);
      p.setXYZ(i, x * k, p.getY(i), z * k);
    }
    geo.computeVertexNormals();
    geo.rotateX(Math.PI / 2);
    geo.translate(c[0], -c[1], z0);
    return add(geo, m);
  };
  // beads strung or set in a row, one mesh of them all (at: three's points)
  const beads = (at, r, m) => {
    const b = new THREE.SphereGeometry(r * u, 10, 8), bp = b.attributes.position.array, bn = b.attributes.normal.array, bi = b.index.array;
    const pos = [], nor = [], idx = [];
    for (const c of at) {
      const n = pos.length / 3;
      for (let i = 0; i < bp.length; i += 3) { pos.push(bp[i] + c.x, bp[i + 1] + c.y, bp[i + 2] + c.z); nor.push(bn[i], bn[i + 1], bn[i + 2]); }
      for (const i of bi) idx.push(i + n);
    }
    b.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    return add(g, m);
  };
  const tube = (pts, r, m, seg = 64) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), seg, r * u, 10), m);

  // the base, off to the shade's side and back: a walnut plinth, a brass foot on it, its edge
  // beaded, its bell gadrooned
  const ph = 13, B = [S[0] - 0.24 * H, S[1] - 0.13 * H];
  turned([[0, 0], [103, 0], [105, 2], [105, 5], [101, 6.5], [101, 9], [104, 10], [103, 12], [99, ph], [0, ph]], B, zt, walnut);
  const zf = zt + ph * u;
  turned([[0, 0], [93, 0], [95, 3], [93, 7], [88, 9], [76, 10], [71, 13], [74, 16], [72, 17], [0, 17]], B, zf, brass);
  beads(Array.from({ length: 64 }, (_, i) => { const a = i / 64 * Math.PI * 2; return W([B[0] + Math.cos(a) * 84 * u, B[1] + Math.sin(a) * 84 * u, zf + 10.5 * u]); }), 2.9, brass);
  ribbed([[0, 16], [69, 16], [73, 19], [70, 23], [60, 27], [47, 29], [38, 31], [0, 31]], B, zf, brass, 22, 0.13);
  turned([[0, 30], [36, 30], [31, 34], [24, 43], [28, 50], [23, 55], [13, 58], [0, 59]], B, zf, brass);
  turned([[0, 0], [41, 0], [42, 1.6], [41, 3], [0, 3]], B, zf + 29 * u, dull);
  // the stem: up past the bulb's height, a swell, its collars, and reeded above them
  const z0 = zf + 55 * u, top = S[2] + 0.02 * H, h = (top - z0) / u;
  turned([[0, 0], [19, 0], [19, 9], [12, 13], [11.5, h * 0.2], [14, h * 0.24], [20, h * 0.29], [22, h * 0.33], [15, h * 0.37], [11.5, h * 0.4], [11.5, h * 0.44], [16.5, h * 0.455], [16.5, h * 0.47], [11, h * 0.485], [0, h * 0.485]], B, z0, brass);
  ribbed([[0, h * 0.48], [13, h * 0.485], [12.2, h * 0.6], [11.4, h - 24], [0, h - 22]], B, z0, brass, 12, 0.26);
  turned([[0, h - 23], [11.5, h - 23], [16.5, h - 18], [16.5, h - 8], [11.5, h - 4], [0, h]], B, z0, brass);
  turned([[0, 0], [6, 0], [7, 3], [10.5, 9], [9.5, 15], [5, 18.5], [2, 19.5], [3.6, 22], [2.2, 25], [0, 27]], B, top + 11 * u, brass);
  const T = [B[0], B[1], top];
  add(new THREE.SphereGeometry(17.5 * u, 24, 16).translate(...W(T).toArray()), brass);
  // a thumb screw through the joint
  { const g = new THREE.CylinderGeometry(7 * u, 7 * u, 46 * u, 18); g.translate(...W(T).toArray()); add(g, dull); }
  // the arm: out of the top joint, up and over to the swivel behind the shade
  const back = shade.back, P = [S[0] - D[0] * (back + 12 * u), S[1] - D[1] * (back + 12 * u), S[2] - D[2] * (back + 12 * u)];
  const mix = (a, b, k, up = 0) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k + up];
  const arm = new THREE.CatmullRomCurve3([W(T), W(mix(T, P, 0.28, 62 * u)), W(mix(T, P, 0.7, 52 * u)), W(P)], false, 'centripetal');
  add(new THREE.TubeGeometry(arm, 48, 8.6 * u, 14), brass);
  add(new THREE.SphereGeometry(13 * u, 20, 14).translate(...W(P).toArray()), brass);
  { // a scroll under the arm, from the stem out to it, curled at both its ends
    const T3 = W(T), dir = W(P).sub(T3).setZ(0).normalize(), at = (s, z) => T3.clone().addScaledVector(dir, s).setZ(z);
    const Q = arm.getPoint(0.4), sQ = Q.clone().sub(T3).dot(dir), zQ = Q.z - 12 * u, zA = top - 150 * u;
    const sA = 31 * u, bez = new THREE.CubicBezierCurve3(at(sA, zA), at(sA + 50 * u, zA - 8 * u), at(sQ - 70 * u, zQ - 66 * u), at(sQ, zQ));
    tube(bez.getPoints(40), 4.6, brass);
    const curl = (s0, z0_, a0, sign, r0) => Array.from({ length: 40 }, (_, i) => {       // a spiral from (s0, z0_), turning
      const t = i / 39, r = r0 * (1 - 0.72 * t), a = a0 + sign * t * Math.PI * 2.3;
      const cs = s0 - Math.cos(a0) * r0 * u, cz = z0_ - Math.sin(a0) * r0 * u;
      return at(cs + Math.cos(a) * r * u + Math.cos(a0) * (r0 - r) * u * 0.5, cz + Math.sin(a) * r * u + Math.sin(a0) * (r0 - r) * u * 0.5);
    });
    tube(curl(sA, zA, -1.73, -1, 18), 3.6, brass);
    tube(curl(sQ, zQ, 2.32, -1, 14), 3.2, brass);
    beads([at(sQ, zQ + 7 * u), at(12 * u, zA + 16 * u)], 5.5, brass);
  }

  // the shade: a bell of enamelled metal about the bulb, its back to the swivel, its mouth ahead
  // along the axis; across and along as the cone is shaped
  const V = [D[1] * Ux[2] - D[2] * Ux[1], D[2] * Ux[0] - D[0] * Ux[2], D[0] * Ux[1] - D[1] * Ux[0]];
  const basis = new THREE.Matrix4().makeBasis(W(Ux).multiplyScalar(shade.ru), W(D), W(V).multiplyScalar(shade.rv)).setPosition(W(S));
  const swell = new THREE.SplineCurve([[0.26, -0.74], [0.43, -0.585], [0.66, -0.37], [0.82, -0.1], [0.915, 0.3], [0.97, 0.7], [1.0, 1.0]]
    .map(([r, t]) => new THREE.Vector2(r, t))).getPoints(40);
  const bell = [[0.001, -1], [0.17, -0.985], [0.22, -0.9]].map(([r, t]) => new THREE.Vector2(r, t)).concat(swell)
    .map((p) => new THREE.Vector2(p.x, p.y < 0 ? p.y * shade.back : p.y * shade.open));
  const shell = new THREE.LatheGeometry(bell, 80);
  shell.applyMatrix4(basis); shell.computeVertexNormals();
  add(shell, enamel);
  // (inside: the same, a hair in, its reflector)
  const lining = new THREE.LatheGeometry(bell.map((p) => new THREE.Vector2(p.x * 0.975, p.y * 0.975)), 80);
  lining.applyMatrix4(basis); lining.computeVertexNormals();
  add(lining, reflector);
  const C = [S[0] + D[0] * shade.open, S[1] + D[1] * shade.open, S[2] + D[2] * shade.open];
  const ring = new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => {
    const a = i / 48 * Math.PI * 2, c = Math.cos(a) * shade.ru, s = Math.sin(a) * shade.rv;
    return W([C[0] + Ux[0] * c + V[0] * s, C[1] + Ux[1] * c + V[1] * s, C[2] + Ux[2] * c + V[2] * s]);
  }), true);
  add(new THREE.TubeGeometry(ring, 96, 4.2 * u, 10, true), brass);
  // beading set along the rim, and two gilt lines round the shade above it
  beads(Array.from({ length: 76 }, (_, i) => {
    const a = i / 76 * Math.PI * 2, c = Math.cos(a) * shade.ru * 1.012, s = Math.sin(a) * shade.rv * 1.012, o = shade.open - 9 * u;
    return W([S[0] + D[0] * o + Ux[0] * c + V[0] * s, S[1] + D[1] * o + Ux[1] * c + V[1] * s, S[2] + D[2] * o + Ux[2] * c + V[2] * s]);
  }), 2.7, brass);
  for (const [t, r, w] of [[0.56, 0.953, 1.5], [0.66, 0.968, 0.8]]) {
    const o = shade.open * t, k = r * 1.006;
    const band = new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => {
      const a = i / 48 * Math.PI * 2, c = Math.cos(a) * shade.ru * k, s = Math.sin(a) * shade.rv * k;
      return W([S[0] + D[0] * o + Ux[0] * c + V[0] * s, S[1] + D[1] * o + Ux[1] * c + V[1] * s, S[2] + D[2] * o + Ux[2] * c + V[2] * s]);
    }), true);
    add(new THREE.TubeGeometry(band, 96, w * u, 6, true), brass);
  }
  // a collar and a finial on its back
  { const axis = W(D).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    const collar = new THREE.CylinderGeometry(0.19 * shade.ru, 0.2 * shade.ru, 11 * u, 28);
    collar.applyQuaternion(q).translate(...W([S[0] - D[0] * back * 0.95, S[1] - D[1] * back * 0.95, S[2] - D[2] * back * 0.95]).toArray());
    add(collar, brass); }
  { // the pull chain hanging from the collar (straight down), an acorn at its end
    const at = [S[0] - D[0] * back * 0.95, S[1] - D[1] * back * 0.95, S[2] - D[2] * back * 0.95 - 0.2 * shade.ru];
    beads(Array.from({ length: 24 }, (_, i) => W([at[0], at[1], at[2] - i * 5.2 * u])), 2.3, brass);
    turned([[0, 0], [2.5, 1], [6.5, 6], [7.6, 12], [5.5, 17], [7, 18.5], [6.5, 22], [3, 24], [0, 25]], at, at[2] - (23 * 5.2 + 25) * u, brass);
  }
  // the bulb, and its light about it
  add(new THREE.SphereGeometry(22 * u, 24, 16).translate(...W([S[0] + D[0] * 6 * u, S[1] + D[1] * 6 * u, S[2] + D[2] * 6 * u]).toArray()), bulb);
  const glow = new THREE.Sprite(kept.glow ||= (() => {
    const gc = document.createElement('canvas'); gc.width = gc.height = 128;
    const gx = gc.getContext('2d'), gr = gx.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,236,200,.85)'); gr.addColorStop(0.25, 'rgba(255,214,160,.32)'); gr.addColorStop(0.6, 'rgba(255,196,130,.08)'); gr.addColorStop(1, 'rgba(255,190,120,0)');
    gx.fillStyle = gr; gx.fillRect(0, 0, 128, 128);
    const tex = kept.tex = new THREE.CanvasTexture(gc); tex.colorSpace = THREE.NoColorSpace;
    return new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  })());
  glow.position.copy(W([S[0] + D[0] * shade.open * 0.9, S[1] + D[1] * shade.open * 0.9, S[2] + D[2] * shade.open * 0.9]));
  glow.scale.set(330 * u, 330 * u, 1); glow.renderOrder = 40;
  grp.add(glow);
  // the dark under it on the table: close under the foot, and faint and wide under the shade
  const ao = (i, c, rad, a, order) => {
    const m = kept.ao[i] ||= new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Vector2() }, rad: { value: new THREE.Vector2() }, a: { value: 0 }, view: { value: new THREE.Vector2() } },
      vertexShader: VS, fragmentShader: AO_FS, transparent: true, depthWrite: false });
    m.uniforms.c.value.set(...c); m.uniforms.rad.value.set(...rad); m.uniforms.a.value = a; m.uniforms.view.value.set(innerWidth, innerHeight);
    const g = new THREE.PlaneGeometry(rad[0] * 4, rad[1] * 4).translate(c[0], -c[1], zt + 0.15);
    add(g, m, order);
  };
  ao(0, [B[0] + 8 * u, B[1] + 12 * u], [126 * u, 119 * u], 0.64, -4);
  ao(1, [S[0] + 24 * u, S[1] + 40 * u], [190 * u, 150 * u], 0.24, -4);
  return { grp, glow, dispose() { grp.traverse((m) => { if (m.isMesh) m.geometry.dispose(); }); } };
}
