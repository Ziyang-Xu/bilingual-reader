// The book slide on the desk (docs/design.md §3.3): the Victorian answer to the books in hand, kept
// upright at the back of the writing table between two ends that fold up on hinges, its base drawn
// out as more go on it (two walnut rails, one sliding in the other). Walnut, French polished; the
// ends shaped at the head, a brass bead along it and a rosette at the middle of each, as a Viennese
// cabinet maker of the 1870s made it: restrained, the brass small. Made in mm as the other desk
// things are (x along it, y back from its front edge's middle, z up off the desk); the books stand on
// its top, z = TOP, spines toward -y.
//
// Made once, at any length it is drawn out to: setLen(L) moves the right end, slides the inner rail
// (its two end rings of vertices moved in place, its grain not stretched: the texture's u follows x),
// and nothing is made or let go of; the shadow is worked out per pixel (the slide's three boards swept
// along the light), not baked. The books' places in it (restLayout) and what lengths it may have are
// here too, for shelf.js to move the books by.
import * as THREE from './vendor/three.module.js';
import { lampShare } from './pbr_mat.js?v=1798100997';
import { pbrCanvas } from './pbr.js?v=1798100997';

export const SLIDE = {
  DEPTH: 118,          // front to back
  TOP: 17,             // the base's top (what the books stand on)
  END: 11,             // an end's thickness
  END_H: 158,          // an end's height over the base
  LEAN: .04,           // the ends lean out a little, as a slide's do when held by its books (rad)
  MIN: 56, MAX: 496,   // how short and how long it draws out (outside of the ends): short enough that one or two books are held, not so long as to reach the sandglasses
  FROM: 17,            // where the books start (the left end's inner face, and the right end's from its own side)
  GAP: .3,             // between two books standing side by side
  BOOK_Y: -118 / 2 + 5,// where the books' spines stand (y)
  PIVOT: 15,           // an end's inner foot, from its side's edge
  FACE: 16.2,          // an end's inner face (its bevel past the foot), from its side's edge
  LEAN_MAX: 6 * Math.PI / 180,   // a book leaning on its neighbour: no more
};

// The books of a run, thicknesses Ts and heights Hs, left to right, in the slide at rest: where each stands, how long it is
// drawn out, and how far the last of them leans (rad, onto the one beside it: only when the slide is too short to close on it).
export function restLayout(Ts, Hs) {
  const { FROM, GAP, MIN, MAX } = SLIDE, n = Ts.length, xs = [];
  let x = FROM;
  for (let i = 0; i < n; i++) { xs.push(x); x += Ts[i] + GAP; }
  const need = (n ? x - GAP : FROM) + FROM, len = Math.max(MIN, Math.min(MAX, need));
  let lean = 0;
  if (n && len > need + .2) {                              // (a slide at its shortest, and the books too few for it: the last stands against
    xs[n - 1] = len - FROM - Ts[n - 1];                    // the right-hand end, its head leaning onto the one beside it)
    lean = leanOf(Hs[n - 1], xs[n - 1] - (n > 1 ? xs[n - 2] + Ts[n - 2] : SLIDE.FACE));
  }
  return { xs, len, lean };
}
// how far (rad) a book leans left, its foot d mm from what it leans on: its head just reaches it, to LEAN_MAX at most
export const leanOf = (H, d) => d <= .05 ? 0 : Math.asin(Math.min(d, H * Math.sin(SLIDE.LEAN_MAX)) / H);

// kit: shelf.js's { mat, T, canvas, grain, gold, rng, once, own (a material of its own), LU }
export function makeBookSlide(kit) {
  const { mat, T, canvas, grain, once } = kit;
  const { DEPTH, TOP, END, END_H, LEAN, PIVOT, FACE } = SLIDE;
  const mesh = (g, geo, m, order = 4) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; g.add(o); return o; };
  // (texture coordinates in mm made into repeats of `per` mm)
  const perMm = (geo, per, rot = false) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) { const u = uv.getX(i) / per, v = uv.getY(i) / per; uv.setXY(i, rot ? v : u, rot ? u : v); }
    return geo;
  };
  const walnutT = once('slideWalnut', () => T(pbrCanvas('walnut_fine', { w: 512, h: 256, tone: [96, 64, 42], contrast: .85 }) || pbrCanvas('walnut', { w: 512, h: 256, tone: [96, 64, 42], contrast: .85 }) || (() => {
    const [c, x] = canvas(256, 128, 1); x.fillStyle = 'rgb(92,62,41)'; x.fillRect(0, 0, 256, 128); grain(x, 256, 128, 6); return c;
  })(), { repeat: true }));
  const walnut = once('slideWalnutM', () => { const m = mat(walnutT, { k: .52, lo: .34, gloss: 1, rough: .22, f0: .045, bump: .35, solid: true }); m.uniforms.tint?.value.setScalar(.6); return m; });
  const walnutDark = once('slideWalnutDarkM', () => { const m = mat(walnutT, { k: .5, lo: .34, gloss: 1, rough: .26, f0: .045, solid: true }); m.uniforms.tint?.value.setScalar(.42); return m; });
  const brassT = once('slideBrass', () => {
    const scanned = pbrCanvas('brass', { w: 256, h: 256, tint: [226, 184, 110], tintAlpha: .42, contrast: 1.04 });
    if (scanned) return T(scanned, { repeat: true });
    const [c, x] = canvas(64, 64, 1); x.fillStyle = 'rgb(176,136,70)'; x.fillRect(0, 0, 64, 64); grain(x, 64, 64, 12); return T(c, { repeat: true });
  });
  const brass = once('slideBrassM', () => mat(brassT, { k: .5, lo: .35, gloss: 1, rough: .26, metal: 1, solid: true }));

  // the base's section (y, z): a plinth with a small cove under a rounded top edge, front and back; counter-clockwise
  function section(d, h, inset = 0) {
    const s = new THREE.Shape(), a = inset, b = d - inset;
    s.moveTo(a, 0); s.lineTo(b, 0);
    s.lineTo(b, h - 6); s.quadraticCurveTo(b - 3, h - 5, b - 3, h - 3); s.quadraticCurveTo(b - 3, h, b - 6, h);
    s.lineTo(a + 6, h); s.quadraticCurveTo(a + 3, h, a + 3, h - 3); s.quadraticCurveTo(a + 3, h - 5, a, h - 6);
    s.lineTo(a, 0);
    const p = s.getPoints(4).map((v) => v.clone().sub(new THREE.Vector2(d / 2, 0)));   // (y from the middle)
    while (p.length > 1 && p[0].distanceTo(p[p.length - 1]) < 1e-6) p.pop();
    return p;
  }
  // A rail: a prism along x with the given section, its two end rings of vertices free to move (setX(x0, x1): the end faces and the
  // side walls' texture coordinate u = x / per follow, so that its grain neither stretches nor slides)
  function rail(pts, per) {
    const n = pts.length, pos = [], nor = [], uv = [], idx = [], ring = [], side = [];
    const seg = pts.map((a, i) => { const b = pts[(i + 1) % n], e = b.clone().sub(a).normalize(); return new THREE.Vector2(e.y, -e.x); });   // (outward normals)
    const arc = [0]; for (let i = 0; i < n; i++) arc.push(arc[i] + pts[(i + 1) % n].distanceTo(pts[i]));
    const smooth = Math.cos(.7);
    // (the normal at a vertex: the two walls' mean if they meet at a slight angle, else the wall's own: s the one leaving it, else the one arriving)
    const nAt = (i, s) => { const a = seg[(i + n - 1) % n], b = seg[i]; return a.dot(b) > smooth ? a.clone().add(b).normalize() : (s ? b : a); };
    const push = (x, p, nx, ny, nz, u, v, r, sd) => { pos.push(x, p.x, p.y); nor.push(nx, ny, nz); uv.push(u, v); ring.push(r); side.push(sd); };
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], k = pos.length / 3, na = nAt(i, true), nb = nAt((i + 1) % n, false);
      push(0, a, 0, na.x, na.y, 0, arc[i] / per, 0, 1); push(0, b, 0, nb.x, nb.y, 0, arc[i + 1] / per, 0, 1);
      push(1, b, 0, nb.x, nb.y, 0, arc[i + 1] / per, 1, 1); push(1, a, 0, na.x, na.y, 0, arc[i] / per, 1, 1);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const tri = THREE.ShapeUtils.triangulateShape(pts, []);
    for (const r of [0, 1]) {                                // (the end faces: counter-clockwise seen from outside)
      const k = pos.length / 3, sx = r ? 1 : -1;
      for (const p of pts) push(r, p, sx, 0, 0, p.x / per, p.y / per, r, 0);
      for (const t of tri) {
        const area = (pts[t[1]].x - pts[t[0]].x) * (pts[t[2]].y - pts[t[0]].y) - (pts[t[1]].y - pts[t[0]].y) * (pts[t[2]].x - pts[t[0]].x);
        idx.push(k + t[0], k + t[(area > 0) === (sx > 0) ? 1 : 2], k + t[(area > 0) === (sx > 0) ? 2 : 1]);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
    const P = geo.attributes.position.array, U = geo.attributes.uv.array;
    geo.userData.setX = (x0, x1) => {
      for (let i = 0; i < ring.length; i++) {
        const x = ring[i] ? x1 : x0;
        P[i * 3] = x;
        if (side[i]) U[i * 2] = x / per;
      }
      geo.attributes.position.needsUpdate = geo.attributes.uv.needsUpdate = true;
    };
    return geo;
  }
  // an end's outline (y, z from the hinge): upright sides, a crest rising to the middle in two
  // reverse curves and a small square head
  function endShape() {
    const w = DEPTH - 14, h = END_H, s = new THREE.Shape(), m = w / 2;
    s.moveTo(0, 0); s.lineTo(w, 0); s.lineTo(w, h - 34);
    s.bezierCurveTo(w - 6, h - 20, m + 22, h - 22, m + 12, h - 8);
    s.lineTo(m + 12, h); s.lineTo(m - 12, h); s.lineTo(m - 12, h - 8);
    s.bezierCurveTo(m - 22, h - 22, 6, h - 20, 0, h - 34);
    s.lineTo(0, 0);
    return s;
  }
  function rosette() {
    const ros = new THREE.Group();
    mesh(ros, new THREE.CylinderGeometry(10, 11, 2.2, 32), brass);
    mesh(ros, new THREE.LatheGeometry([[0, 4.4], [3, 4], [5, 2.6], [6.2, 1.1], [6.2, 0]].map(([r, h]) => new THREE.Vector2(r, h)), 24), brass);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; mesh(ros, new THREE.SphereGeometry(1.5, 8, 6).translate(Math.cos(a) * 8, 1.5, Math.sin(a) * 8), brass); }
    return ros;
  }
  // one end, leaning out about its inner foot at x (side: -1 the left end, +1 the right)
  function end(g, x, side) {
    const e = new THREE.Group();
    const geo = new THREE.ExtrudeGeometry(endShape(), { depth: END, bevelEnabled: true, bevelThickness: 1.2, bevelSize: 1.2, bevelSegments: 2, curveSegments: 10 });
    // (section x → y, section y → z, extrusion → x)
    geo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, -(DEPTH - 14) / 2, 0, 1, 0, 0, 0, 0, 0, 1));
    mesh(e, perMm(geo, 220, true), walnut);
    // (a sunk panel on each face, darker, a fillet of brass round it, and a rosette at its head)
    for (const face of [-1, 1]) {
      const fx = face < 0 ? -.45 : END + .45, pw = DEPTH - 50, ph = END_H - 78, pz = 20 + ph / 2;
      mesh(e, new THREE.BoxGeometry(.8, pw, ph).translate(fx, 0, pz), walnutDark);
      for (const [w, h, y, z] of [[pw + 3, 1.6, 0, pz + ph / 2 + .8], [pw + 3, 1.6, 0, pz - ph / 2 - .8], [1.6, ph, pw / 2 + .8, pz], [1.6, ph, -pw / 2 - .8, pz]])
        mesh(e, new THREE.BoxGeometry(1.2, w, h).translate(fx + face * .35, y, z), brass);
      const r = rosette(); r.rotation.z = face < 0 ? Math.PI / 2 : -Math.PI / 2; r.position.set(face < 0 ? -1.2 : END + 1.2, 0, END_H - 46); e.add(r);
    }
    // (a turned brass finial on its head)
    mesh(e, new THREE.LatheGeometry([[0, 0], [5.5, 0], [5.5, 2], [3, 3.5], [2.4, 5.5], [5.2, 9], [5.6, 11.5], [4.4, 14], [1.6, 16], [2.4, 17.5], [0, 19.5]].map(([r, h]) => new THREE.Vector2(r, h)), 24).rotateX(Math.PI / 2).translate(END / 2, 0, END_H), brass);
    // (a brass bead along its head)
    const pts = endShape().getPoints(24).filter((p) => p.y > END_H - 36).sort((a, b) => a.x - b.x);
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(END / 2, p.x - (DEPTH - 14) / 2, p.y + .9)));
    mesh(e, new THREE.TubeGeometry(curve, 48, 1.15, 6, false), brass);
    // (its hinge: a knuckle along the inner foot, within the end's own thickness: the books never meet it)
    mesh(e, new THREE.CylinderGeometry(2.2, 2.2, DEPTH - 30, 12).translate(side < 0 ? END - .8 : .8, 0, 2.2), brass);
    // (leaning out about its inner foot)
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, TOP);
    e.position.set(side < 0 ? -END : 0, 0, 0);
    pivot.rotation.y = side < 0 ? -LEAN : LEAN;
    pivot.add(e);
    g.add(pivot);
    return pivot;
  }

  // ---------------------------------------------------------------- its shadow
  // On the desk, worked out per pixel from the light (the room's, a direction, or the lamp's, a point; whichever shows, by the lamp's
  // state): each of its three boards (the base, the two ends) is a prism whose shadow is the hull of its footprint thrown from its bottom
  // and from its top (a rectangle moved along the light, or scaled about the lamp), as the signed distance to that polygon, softer toward
  // the far end of the shadow; where the base meets the desk, darker. The union of the three. In the slide's own mm.
  const shadowMat = kit.own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    uniforms: { box: { value: new THREE.Vector4() }, len: { value: SLIDE.MIN }, room: { value: new THREE.Vector3(-.4, -.52, .76) }, lamp: { value: new THREE.Vector3(0, 0, 900) }, ...kit.LU },
    vertexShader: 'uniform vec4 box; varying vec2 vL; varying vec3 vW; void main() { vL = mix(box.xy, box.zw, position.xy + 0.5); vec4 w = modelMatrix * vec4(vL, 0.25, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float len; uniform vec3 room, lamp; varying vec2 vL; varying vec3 vW;
      ${lampShare()}
      const float TOP = ${TOP.toFixed(1)}, HALF = ${(DEPTH / 2).toFixed(1)}, EH = ${(DEPTH / 2 - 7).toFixed(1)}, ET = ${END.toFixed(1)}, EZ = ${(TOP + END_H).toFixed(1)}, EP = ${PIVOT.toFixed(1)};
      float sup(vec2 n, vec2 c, vec2 h) { return dot(n, c) + abs(n.x) * h.x + abs(n.y) * h.y; }
      // the polygon that is the hull of two axis-aligned rectangles (centre, half size): signed distance, from a few of its edges' normals
      float hull(vec2 p, vec2 c0, vec2 h0, vec2 c1, vec2 h1) {
        float f = -1e9;
        for (int i = 0; i < 4; i++) {
          vec2 n = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(-1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
          f = max(f, dot(n, p) - max(sup(n, c0, h0), sup(n, c1, h1)));
        }
        for (int i = 0; i < 4; i++) {
          vec2 s = vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0), e = (c1 + h1 * s) - (c0 + h0 * s);
          if (dot(e, e) < 1e-4) continue;
          vec2 n = normalize(vec2(-e.y, e.x));
          for (int j = 0; j < 2; j++) { f = max(f, dot(n, p) - max(sup(n, c0, h0), sup(n, c1, h1))); n = -n; }
        }
        return f;
      }
      // how much of a prism (footprint centre c, half size h, between heights z0 and z1) shades p: 0..1 (and its density, by how far along the shadow)
      vec2 prism(vec2 p, vec2 c, vec2 h, float z0, float z1, bool lampOn) {
        vec2 c0, c1, h0 = h, h1 = h; float k0 = 1.0, k1 = 1.0;
        if (lampOn) {
          float zl = lamp.z; k0 = zl / (zl - min(z0, zl * 0.62)); k1 = zl / (zl - min(z1, zl * 0.62));
          c0 = lamp.xy + (c - lamp.xy) * k0; c1 = lamp.xy + (c - lamp.xy) * k1; h0 = h * k0; h1 = h * k1;
        } else { c0 = c - room.xy / room.z * z0; c1 = c - room.xy / room.z * z1; }
        vec2 d = c1 - c0; float dd = dot(d, d);
        float s = dd > 1e-3 ? clamp(dot(p - c0, d) / dd, 0.0, 1.0) : 0.0;        // (how far along the shadow: its end is the softer)
        // (the lit mouth of the lamp's shade is some 80 mm wide: the edge is as soft as that seen past what throws it, k - 1 of it)
        float w = lampOn ? 0.7 + 40.0 * (mix(k0, k1, s) - 1.0) : mix(0.7, 0.7 + 0.055 * z1, s);
        float f = hull(p, c0, h0, c1, h1);
        return vec2(1.0 - smoothstep(-w, w, f), 1.0 - 0.3 * s);
      }
      // the three boards' shadow in one light, the lamp's or the room's
      float thrown(vec2 p, bool lampOn) {
        vec2 b = prism(p, vec2(len * 0.5, 0.0), vec2(len * 0.5, HALF), 0.0, TOP, lampOn);
        vec2 l = prism(p, vec2(EP - ET * 0.5, 0.0), vec2(ET * 0.5 + 1.2, EH + 1.2), TOP, EZ, lampOn);
        vec2 r = prism(p, vec2(len - EP + ET * 0.5, 0.0), vec2(ET * 0.5 + 1.2, EH + 1.2), TOP, EZ, lampOn);
        return max(b.x * b.y, max(l.x * l.y, r.x * r.y));
      }
      void main() {
        vec2 p = vL;
        // (each light's own shadow, as deep as that light's part of all there is where it falls: the lamp's near black by night close to it)
        float k = lamp.z > 40.0 ? lampShare(vW) : 0.0, a = thrown(p, false) * 0.78 * (1.0 - k);
        if (k > 0.004) a = 1.0 - (1.0 - a) * (1.0 - thrown(p, true) * k);
        // (where it stands on the desk: darkest at the foot of the base, soft about it)
        vec2 q = abs(p - vec2(len * 0.5, 0.0)) - vec2(len * 0.5, HALF);
        float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        a = max(a, 0.62 * (1.0 - smoothstep(-1.5, 4.5, sd)));
        // (the desk ends, ROOM.desk: the shadow was drawn on over the panelling, flat)
        if (roomOrg.w > 0.0) { vec2 m = (vW.xy - roomOrg.xy) * roomOrg.w; a *= (1.0 - smoothstep(477.0, 480.0, m.y)) * (1.0 - smoothstep(917.0, 920.0, abs(m.x))); }
        if (a < 0.004) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, a);
      }`,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));

  // The slide, made once; its length a property of it (g.userData: len, setLen, setLight)
  function make(len = SLIDE.MIN) {
    const g = new THREE.Group(), joint = [];
    const outer = rail(section(DEPTH, TOP, 0), 260), inner = rail(section(DEPTH, TOP - 2.2, 4), 260);
    mesh(g, outer, walnut); mesh(g, inner, walnut);                                    // (the outer rail; the inner one, drawn out of it)
    const seam = mesh(g, new THREE.BoxGeometry(1.4, DEPTH - 10, TOP - 4).translate(.7, 0, (TOP - 4) / 2 + 1), walnutDark);   // (the joint's shadow)
    const pads = [0, 1].map(() => mesh(g, new THREE.CylinderGeometry(9, 9, 1.6, 20).rotateX(Math.PI / 2).translate(0, 0, .8), walnutDark));   // (felt pads)
    end(g, PIVOT, -1);
    const right = end(g, 0, 1);
    const q = mesh(g, new THREE.PlaneGeometry(1, 1), shadowMat, -6); q.userData.isShadow = true;
    function setLen(L) {
      L = Math.max(SLIDE.MIN, Math.min(SLIDE.MAX, L));
      const cut = Math.max(28, Math.min(L - 24, 86));
      outer.userData.setX(0, cut); inner.userData.setX(cut - 4, L);
      seam.position.x = cut; pads[0].position.x = 24; pads[1].position.x = L - 24;
      right.position.x = L - PIVOT;
      shadowMat.uniforms.len.value = L;
      shadowMat.uniforms.box.value.set(-40, -DEPTH / 2 - 60, L + 340, DEPTH / 2 + 340);
      g.userData.len = L;
    }
    // the light as the slide sees it (its own mm): the room's direction, and where the lamp's bulb is (null: none)
    g.userData.setLight = (room, lamp) => {
      shadowMat.uniforms.room.value.copy(room);
      if (lamp) shadowMat.uniforms.lamp.value.copy(lamp); else shadowMat.uniforms.lamp.value.set(0, 0, 0);
    };
    g.userData.ownShadow = true;
    g.userData.setLen = setLen;
    setLen(len);
    return g;
  }
  return { make };
}
