// A book that lies shut on the writing table and is taken up to be looked into: the reading diary (diary.js) and the commonplace book
// (commonplace.js). Its two halves and their leaves, the way up to before one and back, the two curved pages, the leaf that bends as it
// is turned and the corner that lifts where there is nothing more, its shadow, the pointer and the keys, what is made ready between
// frames, and staying open while the study is made again. What it looks like and what stands in it is the book's own (its spec).
import { lampShare } from './pbr_mat.js?v=1798115315';
import { hold, letGoOf } from './held.js?v=1798115315';

export const clamp01 = (t) => Math.max(0, Math.min(1, t));
export const smooth = (t) => t * t * t * (10 + t * (6 * t - 15));    // (of minimum jerk: under way and to rest evenly)
export const part = (p, a, b) => smooth(clamp01((p - a) / (b - a)));

// ---------------- geometry
export function quadGeo(THREE, nx, ny) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array((nx + 1) * (ny + 1) * 3), uv = new Float32Array((nx + 1) * (ny + 1) * 2), idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, b, d, a, d, c); }
  g.setIndex(idx);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
// a surface given by f(s, t) -> [x, y, z, u, v], s and t 0..1
export function surface(g, nx, ny, f) {
  const p = g.attributes.position.array, uv = g.attributes.uv.array;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const k = j * (nx + 1) + i, q = f(i / nx, j / ny);
    p[3 * k] = q[0]; p[3 * k + 1] = q[1]; p[3 * k + 2] = q[2]; uv[2 * k] = q[3]; uv[2 * k + 1] = q[4];
  }
  g.attributes.position.needsUpdate = g.attributes.uv.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
// how far in from the fore edge the outline is at y (its corners round)
export const inset = (y, half, r) => { const d = Math.abs(y) - (half - r); return d > 0 ? r - Math.sqrt(Math.max(0, r * r - d * d)) : 0; };
// rows across a page: close at the head and foot, where the corners turn
export const rowY = (t, half) => -half * Math.cos(Math.PI * t);

// kit: { THREE, mat, T, canvas, gold, grain, once, own, LU, pbrCanvas, rec: () => the desk's record,
//        S, tableZ, mm, view: () => the shelf's view, go: (v), look: (q, instant), host: book.js's { wake, ray, el, bookBox, upload, browsing, leave, openAt } }
// spec: { name, W, H, T, BOARD, R, PW, PH, PX, bulge (the back's round), out (how far it throws its shadow past the boards' line), lieY,
//   openS, turnS, liftS, high, reach and lift (the corner), dip(s),
//   build(env) its boards, back, leaves and whatever else; pose(p) its own moving parts,
//   home() the opening it comes to, paint(page, side, key) (page: { c, x, t, hits }), next(key, dir) -> the key that way or null,
//   load() -> null (nothing had) or { changed }, tip(), probe(key), what(x from the spine, y from the middle, hits) -> { turn, tip, over, ... },
//   act(what, close), keys(e, it) -> was it its, state() and adopt(state) what it holds, stepTurn (its pages painted one a frame before a leaf), warm() a generator run before its pages are painted }
export function openBook(kit, spec) {
  const { THREE, mat, T: tex, canvas, host } = kit;
  const { W, H, T, BOARD, R: R_, PW, PH, PX, bulge, dip } = spec, HX = -W / 2, CUT = T / 2;       // (shut: its middle at 0, 0; the spine at x = HX)
  const g = new THREE.Group(), body = new THREE.Group(), front = new THREE.Group();
  body.matrixAutoUpdate = false;
  g.add(body);
  g.userData.ownShadow = true;
  const mesh = (parent, geo, m, order = 4) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; parent.add(o); return o; };
  // a board: its outline with round corners, from z0, BOARD thick (x from HX to the fore edge)
  const outline = () => {
    const s = new THREE.Shape(), x0 = HX, x1 = W / 2, y = H / 2;
    s.moveTo(x0, -y); s.lineTo(x1 - R_, -y); s.quadraticCurveTo(x1, -y, x1, -y + R_); s.lineTo(x1, y - R_); s.quadraticCurveTo(x1, y, x1 - R_, y); s.lineTo(x0, y); s.lineTo(x0, -y);
    return s;
  };
  const board = (parent, z0, m, dx = 0, dz = 0) => {
    const geo = new THREE.ExtrudeGeometry(outline(), { depth: BOARD - .8, bevelEnabled: true, bevelThickness: .4, bevelSize: .4, bevelOffset: -.4, bevelSegments: 2, curveSegments: 8 });
    geo.translate(0, 0, z0 + .4);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 190, uv.getY(i) / 190);
    geo.translate(dx, 0, dz);
    mesh(parent, geo, m);
  };
  // half a spine: a quarter round from the board's outer face to the cut (backs: open, each lies under the other half's leaves, where they go down
  // to the gutter: its edge at the cut, left as high as it is shut, came through their paper as a thin line)
  const backs = [], SINK = Math.min(CUT * .6, dip(bulge) + .9);
  const spine = (parent, lower, m, dx = 0, dz = 0, uvOf = null, capM = m) => {
    const at = (a) => [HX - bulge * Math.cos(a), lower ? CUT * (1 - Math.sin(a)) : CUT * (1 + Math.sin(a))];
    const geo = surface(quadGeo(THREE, 10, 1), 10, 1, (s, t) => {
      const q = lower ? s : 1 - s, [px, pz] = at(q * Math.PI / 2);
      return [px + dx, (t - .5) * H, pz + dz, ...(uvOf ? uvOf(lower ? .5 - .5 * q : .5 + .5 * q, t) : [s * .05, t * H / 190])];
    });
    backs.push([mesh(parent, geo, m), lower]);
    for (const end of [-1, 1]) {
      const cap = surface(quadGeo(THREE, 10, 1), 10, 1, (s, t) => {
        const [px, pz] = at((end < 0 === lower ? s : 1 - s) * Math.PI / 2);
        return [(t ? HX : px) + dx, end * H / 2, (t ? CUT : pz) + dz, s * .05, t * .05];
      });
      backs.push([mesh(parent, cap, capM), lower]);
    }
  };
  // the leaves of one half: the gilt edges round them, from the board to the pages' face
  const pageX = (s, y) => HX + s * (PW - inset(y, PH / 2, R_ - 1.5));
  const edges = (parent, z0, z1, m, dx = 0, dz = 0) => {
    // (round the outline: the foot out from the spine, the fore edge, the head back)
    const pts = [];
    for (let i = 0; i <= 12; i++) pts.push([(i / 12) * (PW - (R_ - 1.5)), -PH / 2]);
    for (let i = 1; i <= 24; i++) { const y = rowY(i / 24, PH / 2); if (i < 24) pts.push([PW - inset(y, PH / 2, R_ - 1.5), y]); }
    for (let i = 12; i >= 0; i--) pts.push([(i / 12) * (PW - (R_ - 1.5)), PH / 2]);
    let run = 0;
    const at = pts.map((p, i) => (run += i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0));
    const n = pts.length - 1;
    const geo = surface(quadGeo(THREE, n, 1), n, 1, (s, t) => {
      const i = Math.round(s * n), [px, py] = pts[i], za = z0(px), zb = z1(px), z = za + (zb - za) * t;
      return [HX + px + dx, py, z + dz, at[i] / 90, (z - (t ? zb : za)) / 9 + t * (zb - za) / 9];
    });
    mesh(parent, geo, m);
  };


  // ---- the shut book: the back board and its leaves, the front half (hinged at the spine, at the cut), and what else it has. Made
  // when the study is first gone into (need), not with a desk that is only behind the reader
  let made = false;
  function build() {
  if (made) return false;
  made = true;
  // (a sheet of the board's own outline, laid on it at z: its cover's face)
  const sheet = (parent, z, m, dx = 0) => mesh(parent, (() => {
    const geo = new THREE.ShapeGeometry(outline(), 8);
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - HX) / W, (H / 2 - p.getY(i)) / H);
    return geo.translate(dx, 0, z);
  })(), m);
  front.position.set(HX, 0, CUT); body.add(front);
  spec.build({ mesh, body, front, board, spine, edges, sheet, pageX, outline, HX, CUT });
  setPose();
  return true;
  }

  // ---- its shadow: its two halves and the cover as it swings, thrown along the light onto the desk, and onto the open book under it
  const light = { room: new THREE.Vector3(0, 0, 1), lamp: null };
  const shadowOf = () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const Q = () => ({ value: Array.from({ length: 4 }, () => new THREE.Vector2()) });
    const uniforms = { ...kit.LU, qa: Q(), qb: Q(), qc: Q(), la: Q(), lb: Q(), lc: Q(), soft: { value: new THREE.Vector3(1, 1, 1) }, dark: { value: new THREE.Vector3() } };
    const m = kit.own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms,
      vertexShader: 'varying vec2 vL; varying vec3 vW; void main() { vL = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform vec2 qa[4], qb[4], qc[4], la[4], lb[4], lc[4]; uniform vec3 soft, dark; varying vec2 vL; varying vec3 vW;
        ${lampShare()}
        float poly(vec2 p, vec2 v[4]) {
          float d = dot(p - v[0], p - v[0]), s = 1.0;
          for (int i = 0, j = 3; i < 4; j = i, i++) {
            vec2 e = v[j] - v[i], w = p - v[i], b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0.0, 1.0);
            d = min(d, dot(b, b));
            bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
            if (all(c) || all(not(c))) s = -s;
          }
          return s * sqrt(d);
        }
        float one(vec2 a[4], vec2 b[4], vec2 c[4]) {
          return max(max(dark.x * (1.0 - smoothstep(-soft.x, soft.x, poly(vL, a))), dark.y * (1.0 - smoothstep(-soft.y, soft.y, poly(vL, b)))),
            dark.z * (1.0 - smoothstep(-soft.z, soft.z, poly(vL, c))));
        }
        void main() {
          float k = lampShare(vW);
          float d = 1.0 - (1.0 - one(la, lb, lc) * k) * (1.0 - one(qa, qb, qc) * 0.8 * (1.0 - k));
          if (d < 0.004) discard;
          gl_FragColor = vec4(0.0, 0.0, 0.0, d);
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    const o = mesh(g, geo, m, 3);
    o.userData.isShadow = true;
    o.visible = false;
    return o;
  };
  const shade = shadowOf(), onBook = shadowOf();
  shade.renderOrder = -6; onBook.renderOrder = 7; onBook.visible = false;

  // ---- where it is: p 0 shut at its place, 1 open before one
  let p = 0, v = 0, want = 0, at = null, book = null, disposed = false;
  let pages = null, turning = null, lifting = null, prep = null, ahead = null, then = null, shown = null, version = 0, painted = '';
  const rec = () => kit.rec();
  const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Matrix4();
  const now_ = () => (shown ?? spec.home());

  function reckon() {                                     // (the place it goes to: over the book's lower half, its spine in the middle)
    book = host.bookBox?.() || null;
    at = { x: -HX, y: spec.lieY, z: (book ? book.z : 0) + 1.2 };
  }
  // the pose now, in desk mm and turned by yaw
  function pose() {
    // (first up, clear of what stands on the desk on the way, the small crystal star above all; then across; then down)
    const r = rec(), e = part(p, .16, .64);
    const z = at ? spec.high * part(p, .08, .3) - (spec.high - at.z) * part(p, .44, .66) : 0;
    return { x: r.X + ((at?.x ?? r.X) - r.X) * e, y: r.Y + ((at?.y ?? r.Y) - r.Y) * e, z, yaw: r.yaw * (1 - e) };
  }
  // (desk mm into the thing's own, as it stands on the desk)
  const local = (X, Y) => { const r = rec(), c = Math.cos(r.yaw), s = Math.sin(r.yaw), dx = X - r.X, dy = Y - r.Y; return [c * dx + s * dy, -s * dx + c * dy]; };
  function setPose() {
    const r = rec();
    if (!r) return;
    const q = pose(), [lx, ly] = local(q.x, q.y);
    body.matrix.makeTranslation(lx, ly, q.z).multiply(_m.makeRotationZ(q.yaw - r.yaw));
    body.matrixWorldNeedsUpdate = true;
    const open = part(p, .6, 1);
    front.rotation.y = -Math.PI * open;
    for (const [o, lower] of backs) { o.scale.z = 1 - SINK / CUT * open; o.position.z = lower ? 0 : SINK * open; }
    spec.pose?.(p);
    if (pages) for (const o of pages.still) o.visible = p > .3;
    if (made) cast(q, open);
  }
  function cast(q, open) {
    const th = Math.PI * open, c = Math.cos(th), s = Math.sin(th);
    const quad = (pts) => pts.map(([x, y, z]) => _v.set(x, y, z).applyMatrix4(body.matrix).clone());
    const rect = (x0, x1, z) => [[x0, -H / 2, z], [x1, -H / 2, z], [x1, H / 2, z], [x0, H / 2, z]];
    // (the back half where it touches and at its height; the front half's middle plane, wherever it has swung to)
    const sets = [quad(rect(HX - spec.out, W / 2, 0)), quad(rect(HX - spec.out, W / 2, CUT)),
      quad([[0, -H / 2], [W, -H / 2], [W, H / 2], [0, H / 2]].map(([d, y]) => [HX + d * c - (CUT / 2) * s, y, CUT + d * s + (CUT / 2) * c]))];
    const lamp = light.lamp;
    const put = (mshade, plane, clip) => {
      const u = mshade.material.uniforms, out = [];
      const project = (names, throwIt) => sets.forEach((set, i) => set.forEach((pt, j) => {
        const h = Math.max(0, pt.z - plane), [x, y] = throwIt(pt, h);
        u[names[i]].value[j].set(x, y); out.push([x, y]);
      }));
      project(['qa', 'qb', 'qc'], (pt, h) => [pt.x - light.room.x / light.room.z * h, pt.y - light.room.y / light.room.z * h]);
      project(['la', 'lb', 'lc'], (pt, h) => {
        if (!lamp || lamp.z < plane + 20) return [pt.x - light.room.x / light.room.z * h, pt.y - light.room.y / light.room.z * h];
        const k = (lamp.z - plane) / (lamp.z - plane - Math.min(h, (lamp.z - plane) * .62));
        return [lamp.x + (pt.x - lamp.x) * k, lamp.y + (pt.y - lamp.y) * k];
      });
      const high = sets.map((set) => Math.max(0, set.reduce((a, pt) => a + pt.z, 0) / 4 - plane));
      const sof = high.map((h) => 1.4 + .11 * h), dk = [high[0] < 4 ? .7 : .55, .5, .45].map((k, i) => k / (1 + high[i] / 260));
      u.soft.value.set(...sof); u.dark.value.set(...dk);
      // (a book above the plane only: nothing shaded from below)
      if (clip && sets[0][0].z < plane - 2) { mshade.visible = false; return; }
      const xs = out.map((a) => a[0]), ys = out.map((a) => a[1]), m = Math.max(...sof) + 2;
      let box = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m];
      let four = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]];
      if (clip) four = clip;                              // (the open book's own rectangle)
      const a = mshade.geometry.attributes.position.array;
      four.forEach(([x, y], i) => { a[3 * i] = x; a[3 * i + 1] = y; a[3 * i + 2] = plane + .15; });
      mshade.geometry.attributes.position.needsUpdate = true;
      mshade.visible = true;
    };
    put(shade, 0);
    if (book && p > 0) put(onBook, book.z + .2, [[book.x0, book.y0], [book.x1, book.y0], [book.x1, book.y1], [book.x0, book.y1]].map(([X, Y]) => local(X, Y)));
    else onBook.visible = false;
  }
  g.userData.setLight = (room, lamp) => { light.room.copy(room); light.lamp = lamp ? lamp.clone() : null; if (rec()) setPose(); };

  // ---- the open book's pages (made when first wanted, between frames)
  const sheetOf = (s, y) => pageX(s, y) - HX;            // (distance from the spine)
  // the study's eye mixes a still view's frames (post.js), and knows a thing has moved only by its place: a leaf bent, a page painted
  // anew, is told it by moving it a thousandth of a mm (else it is seen through itself)
  let told = 0;
  function tell() {
    if (!pages) return;
    told = (told + 1) % 97;
    for (const o of [...pages.still, ...pages.leaf]) o.position.z = told * .001;
  }
  function makePages() {
    build();
    const set = () => ['l', 'r'].map((side) => {
      const [c, x] = canvas(PW * PX, PH * PX, 1);
      const t = tex(c); t.anisotropy = 8;
      return { c, x, t, side, hits: [] };
    });
    const sets = [set(), set()];
    const paperM = (t, o = {}) => { const m = mat(t, { k: .38, lo: .56, sheet: .72, gloss: .1, rough: .66, solid: true, ...o }); m.uniforms.bias.value = -.5; m.uniforms.most.value = 1.04; return m; };   // (lit no more than its paper's own white: brighter, its print came out tan)
    const NX = 24, NY = 28;
    // left: in the front half, facing down while shut (x from the spine outward; read from the fore edge in once it lies open)
    const left = mesh(front, surface(quadGeo(THREE, NX, NY), NX, NY, (s, t) => {
      const y = rowY(1 - t, PH / 2), d = sheetOf(s, y);
      return [d, y, dip(d), 1 - d / PW, (PH / 2 - y) / PH];
    }), paperM(sets[0][0].t, { side: THREE.DoubleSide }));
    const right = mesh(body, surface(quadGeo(THREE, NX, NY), NX, NY, (s, t) => {
      const y = rowY(t, PH / 2), d = sheetOf(s, y);
      return [HX + d, y, CUT - dip(d), d / PW, (PH / 2 - y) / PH];
    }), paperM(sets[0][1].t, { side: THREE.DoubleSide }));
    const LN = 40;
    const leafGeo = [quadGeo(THREE, LN, NY), quadGeo(THREE, LN, NY)];
    // (its back wound the other way about, its normals then its own: a BackSide material was lit from the wrong side)
    leafGeo[1].setIndex([...leafGeo[1].index.array].reverse());
    const leaf = [mesh(body, leafGeo[0], paperM(sets[0][1].t, { side: THREE.FrontSide }), 5), mesh(body, leafGeo[1], paperM(sets[1][0].t, { side: THREE.FrontSide }), 5)];
    for (const o of leaf) o.visible = false;
    return { sets, cur: 0, left, right, leaf, leafGeo, LN, NY, still: [left, right] };
  }
  function paint(k, i, key) {                             // (set k, page i: of the opening at key)
    const pg = pages.sets[k][i];
    spec.paint(pg, i, key);
    pg.t.needsUpdate = true;
    host.upload?.(pg.t);
    if (k === pages.cur && !turning) tell();
  }
  // (put back: its four pages, some fifty megabytes on the graphics card, let go of; painted again as it is next opened)
  let was = false;
  function rest() { was = false; letGoOf(api); painted = ''; ahead = null; for (const pg of pages?.sets.flat() || []) pg.t.dispose(); }
  // everything an opening needs, a step at a time (none of them a long one)
  function* ready() {
    if (!pages) { pages = makePages(); setPose(); yield; }
    if (spec.warm) yield* spec.warm();                     // (what it must reckon first, a little a frame)
    const key = now_(), stamp = `${JSON.stringify(key)}|${version}`;
    if (painted !== stamp && !turning) {
      paint(pages.cur, 0, key); yield;
      paint(pages.cur, 1, key); yield;
      show(); painted = stamp;
    }
  }
  function show() {
    pages.left.material.uniforms.map.value = pages.sets[pages.cur][0].t;
    pages.right.material.uniforms.map.value = pages.sets[pages.cur][1].t;
    tell();
  }
  function prepare() {
    if (disposed || !made) return;
    const job = ready();
    const go = () => { if (!disposed && !job.next().done) window.Sched?.later(go, { key: `${spec.name}:prep`, prio: 7 }); };
    window.Sched?.later(go, { key: `${spec.name}:prep`, prio: 7 });
  }

  // ---- what is read
  async function load() {
    const got = await spec.load();
    if (disposed || !got) return;
    if (rec()) rec().tip = spec.tip();
    if (got.changed) { version++; if (p > 0 || want) prep = ready(); else if (pages) prepare(); host.wake?.(); }
  }

  // ---- opening, shutting
  function open() {
    if (want === 1) return;
    reckon();
    build();
    want = 1; then = null; was = true; hold(api);
    if (p === 0) shown = null;                            // (opened anew: where it opens of itself)
    load();
    prep = ready();
    look();
    host.wake?.();
  }
  function look(instant = false) {
    if (!at) return;
    const s = Math.max(2, Math.min(9, (innerWidth * .86) / (2 * PW + 14), (innerHeight - 150) / (H + 4)));
    kit.look({ X: 0, Y: at.y, Z: at.z + CUT, yaw: 0, up: 1, s, cy: .48 }, instant);
  }
  // (after: done once it is shut and lies in its place)
  function close(after) {
    if (p === 0 && !want) { after?.(); return; }
    want = 0; then = after || null;
    ahead = null;
    endTurn();
    if (kit.view() === 'held') kit.go('desk');
    if (host.el()) host.el().title = '';
    host.wake?.();
  }
  const isOpen = () => want === 1;

  // ---- turning
  function turn(dir) {
    if (want !== 1 || p < 1 || turning || ahead || !pages || prep) return false;
    const to = spec.next(now_(), dir);
    if (to === null) { lifting = { t: 0, dir }; host.wake?.(); return false; }
    return turnTo(to, dir);
  }
  // a leaf turned over (dir 1 forward, -1 back) to the opening at `to`
  function turnTo(to, dir) {
    if (want !== 1 || p < 1 || turning || ahead || !pages || prep) return false;
    const b = 1 - pages.cur;
    // (pages that take long to paint: one a frame, the leaf lifted once both are there)
    if (spec.stepTurn) ahead = (function* () { paint(b, 0, to); yield; paint(b, 1, to); yield; lift(to, dir); })();
    else { paint(b, 0, to); paint(b, 1, to); lift(to, dir); }
    host.wake?.();
    return true;
  }
  function lift(to, dir) {
    const a = pages.cur, b = 1 - a;
    // forward: the right page lifts, this week's month on its face, next week's days on its back; back: the same leaf the other way
    const [leafFace, leafBack] = dir > 0 ? [pages.sets[a][1], pages.sets[b][0]] : [pages.sets[b][1], pages.sets[a][0]];
    pages.leaf[0].material.uniforms.map.value = leafFace.t;
    pages.leaf[1].material.uniforms.map.value = leafBack.t;
    pages.left.material.uniforms.map.value = pages.sets[dir > 0 ? a : b][0].t;
    pages.right.material.uniforms.map.value = pages.sets[dir > 0 ? b : a][1].t;
    turning = { t: 0, dir, to, b };
    bend(dir > 0 ? 0 : 1);
    for (const o of pages.leaf) o.visible = true;
  }
  // the leaf at e (0 lying on the right, 1 on the left): its length kept, its angle more the nearer the spine, so that it bends over
  function bend(e) {
    const { LN, NY, leafGeo } = pages, air = Math.sin(Math.PI * e);
    const xs = new Float32Array(LN + 1), zs = new Float32Array(LN + 1);
    const step = PW / LN;
    for (let i = 1; i <= LN; i++) {
      const s = (i - .5) / LN, a = Math.PI * e + (e < .5 ? 1 : 1) * (.55 - 1.25 * s) * air;
      const th = Math.max(0, Math.min(Math.PI, a));
      xs[i] = xs[i - 1] + Math.cos(th) * step; zs[i] = zs[i - 1] + Math.sin(th) * step;
    }
    leafGeo.forEach((geo, side) => surface(geo, LN, NY, (s, t) => {
      const y = rowY(t, PH / 2), d = sheetOf(s, y), f = d / step, i = Math.min(LN - 1, Math.floor(f)), k = f - i;
      const x = xs[i] + (xs[i + 1] - xs[i]) * k, z = zs[i] + (zs[i + 1] - zs[i]) * k;
      return [HX + x, y, CUT - dip(d) * (1 - air) + z + .25, side ? 1 - d / PW : d / PW, (PH / 2 - y) / PH];
    }));
    tell();
  }
  function endTurn() {
    if (!turning) return;
    pages.cur = turning.b; shown = turning.to; turning = null;
    for (const o of pages.leaf) o.visible = false;
    show();
  }
  // nothing that way: the corner lifted a little and let down
  function corner(dir, h) {
    const mesh_ = dir > 0 ? pages.right : pages.left, a = mesh_.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), y = a.getY(i), d = dir > 0 ? x - HX : x;
      const near = Math.max(0, 1 - Math.hypot(PW - d, y + PH / 2) / spec.reach), up = h * near * near;
      a.setZ(i, dir > 0 ? CUT - dip(d) + up : dip(d) - up);
    }
    a.needsUpdate = true;
    mesh_.geometry.computeVertexNormals();
    tell();
  }

  // ---- the clock: true while something moves
  function step(dt) {
    if (disposed) return false;
    if (want === 1 && kit.view() !== 'held') { want = 0; ahead = null; endTurn(); }
    let busy = false;
    if (ahead) { if (ahead.next().done) ahead = null; busy = true; }
    if (prep) { if (prep.next().done) prep = null; busy = true; }
    const waiting = want === 1 && p === 0 && !!prep;      // (not under way till its pages are there)
    if (!waiting && (p !== want || v)) {
      // (the pace brought up and down, not set at once: turned back half way, it slows and goes back)
      const dir = want > p ? 1 : want < p ? -1 : 0, top = 1 / spec.openS;
      v += Math.max(-dt * top / .16, Math.min(dt * top / .16, dir * top - v));
      p += v * dt;
      if ((p >= 1 && want === 1) || (p <= 0 && want === 0)) { p = want; v = 0; }
      p = clamp01(p);
      setPose();
      busy = true;
    }
    if (turning) {
      turning.t = Math.min(1, turning.t + dt / spec.turnS);
      const e = smooth(turning.t);
      bend(turning.dir > 0 ? e : 1 - e);
      if (turning.t >= 1) endTurn();
      busy = true;
    }
    if (lifting) {
      lifting.t = Math.min(1, lifting.t + dt / spec.liftS);
      corner(lifting.dir, spec.lift * Math.sin(Math.PI * lifting.t) ** 2);
      if (lifting.t >= 1) lifting = null;
      busy = true;
    }
    if (p === 0 && want === 0 && was) rest();
    if (p === 0 && want === 0 && then) { const f = then; then = null; setTimeout(f, 0); }
    return busy || (p !== want);
  }

  // ---- the pointer: the window's point on the open pages, in mm from the spine (x) and from the middle (y)
  function onPages(cx, cy) {
    const [o, d] = host.ray(cx, cy);
    if (d.z >= -1e-6) return null;
    const planeZ = kit.tableZ + (at.z + CUT) * kit.S, t = (planeZ - o.z) / d.z, hit = o.clone().addScaledVector(d, t);
    const zero = kit.mm(0, 0, 0);
    const x = (hit.x - zero.x) / kit.S - (at.x + HX), y = (hit.y - zero.y) / kit.S - at.y;
    return Math.abs(x) <= PW + 2 && Math.abs(y) <= H / 2 ? { x, y } : null;
  }
  function what(cx, cy) {
    const q = onPages(cx, cy);
    return q ? spec.what(q.x, q.y, pages?.sets[pages.cur]) : { out: true };
  }
  function click(cx, cy) {
    if (p < 1) { close(); return; }                       // (clicked again on its way: back)
    const w = what(cx, cy);
    if (w.out) close();
    else if (w.turn) turn(w.turn);
    else spec.act?.(w, api);
  }
  let swipe = { t: -1e9, sum: 0, done: false };
  function wheel(e) {
    if (e.timeStamp - swipe.t > 180) swipe = { sum: 0, done: false };
    swipe.t = e.timeStamp;
    if (swipe.done || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    swipe.sum += e.deltaX * (e.deltaMode ? 30 : 1);
    if (Math.abs(swipe.sum) >= 40) { swipe.done = true; turn(Math.sign(swipe.sum)); }
  }
  function key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || ['Shift', 'Tab'].includes(e.key)) return false;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turn(e.key === 'ArrowRight' ? 1 : -1);
    else if (e.key === 'Escape') close();
    else if (e.key === 's' || e.key === 'S') close(() => host.leave());
    else spec.keys?.(e, api);
    return true;
  }

  const api = {
    g, need: build, step, open, close, isOpen, turn, turnTo, click, wheel, key, prepare, load,
    hover: (cx, cy) => (p < 1 ? {} : what(cx, cy)),
    active: () => (want === 1 || p > 0) && !disposed,
    wanted: () => want === 1,
    settle() { setPose(); },
    // (made again while open, the window changed: open again at once, at the same place)
    state: () => (want === 1 ? { key: turning?.to ?? shown, data: spec.state() } : null),
    restore(st) {
      spec.adopt(st.data); shown = st.key; reckon(); want = 1; p = 1; v = 0; was = true; hold(api);
      build();
      prep = null; for (const k of ready()) void k;
      setPose(); look(true); load();
    },
    shown: () => now_(),
    // (for tests)
    seek(x) { p = x; setPose(); g.updateMatrixWorld(true); return body; },
    probe: () => ({ p, want, ...spec.probe(shown), turning: !!turning || !!ahead, lifting: !!lifting, ready: !!painted && !prep, at, book }),
    dispose() { disposed = true; letGoOf(api); rest(); },
  };
  return api;
}
