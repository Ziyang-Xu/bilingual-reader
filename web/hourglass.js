// The four sandglasses on the study's desk (沙漏), and the time they keep.
//
// The kind that stood by a pulpit or on a lecturer's table: four glasses side by side in one frame, that run a quarter of an hour, a half, three
// quarters and an hour. Turned over once, they show without being set how long one has been sitting: the first is empty at a quarter past, the
// last at the hour. Pressed, the frame is taken up, turned and set down, and the sand runs; pressed while it runs, the rest is let run down
// at once (it is done with). At each quarter a line is said in the reader too, wherever one is.
//
// What the sand does is worked out from the clock alone (when they were turned), so it is right whenever it is looked at, and after the page has
// been shut and opened again. The frame is the same upside down as upright (the half turn that sets it on its other foot carries it onto itself),
// so that once set down it is put back as it was, the sand changed over, and nothing is seen of it.
// In its own mm: x along it, y away from the reader, z up from the desk.
import { makeSolidShadow } from './solidshadow.js?v=1798102428';

const KEY = 'studyGlass';
export const RUNS = [900, 1800, 2700, 3600];              // (s that each runs)
const HOUR = 3600, TURN = 1.7, RUSH = 1.5;                // (s: the turning; the rest let run down)
const FULL = .6;                                          // (of a bulb, the hour's sand; the others' by their time)
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const smooth = (t) => t * t * t * (10 + t * (6 * t - 15));
const part = (p, a, b) => smooth(clamp01((p - a) / (b - a)));

// ---- the time (pure; tested: test_unit.mjs). st: { at, cut }: when the sand began to run, when the rest of it was let down (ms; 0: not)
export function ran(st, now) {                            // (how much of the hour has run, s; Infinity: all of it)
  if (!st?.at) return Infinity;
  let e = Math.max(0, (now - st.at) / 1000);
  if (st.cut) { const c = Math.max(0, (st.cut - st.at) / 1000), p = clamp01((now - st.cut) / 1000 / RUSH); e = p >= 1 ? Infinity : c + (HOUR - c) * p * p; }
  return e >= HOUR ? Infinity : e;
}
export const above = (i, e) => (e === Infinity ? 0 : 1 - Math.min(1, e / RUNS[i]));   // (what is still up in the i-th, of its own sand)
export const nextMark = (st, now) => { const e = ran(st, now); return e === Infinity || st.cut ? null : st.at + (Math.floor(e / 900) + 1) * 900e3; };
const MARKS = ['', '一刻钟到了', '半小时到了', '三刻钟到了', '一小时到了，沙漏完了'];
export const markText = (st, t) => MARKS[Math.round((t - st.at) / 900e3)] || '';
export function tellText(st, now) {
  const e = ran(st, now);
  if (e === Infinity || st.cut) return '沙漏：一刻、半小时、三刻、一小时（点一下翻过来）';
  const gone = Math.floor(e / 60), left = Math.ceil((900 - e % 900) / 60), to = ['一刻钟', '半小时', '三刻钟', '一小时'][Math.floor(e / 900)];
  return `${gone ? `坐了 ${gone} 分钟` : '刚翻过来'}，再过 ${left} 分钟到${to}`;
}
// the frame on its way over, p 0..1: how high it is held, how far turned (its top towards the reader)
export const carried = (p) => ({ up: 44 * Math.sin(Math.PI * clamp01(p)) ** 2, turn: Math.PI * part(p, .13, .87) });

let st = { at: 0, cut: 0 }, overAt = 0, timer = 0;         // (overAt: when it was last taken up, performance.now(); 0: not in hand)
const things = new Set();
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && +s.at) st = { at: +s.at, cut: +s.cut || 0 }; } catch { /* none kept */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } };
function mark() {
  clearTimeout(timer);
  const t = nextMark(st, Date.now());
  if (t === null) return;
  timer = setTimeout(() => {
    // (the machine asleep meanwhile: said only if it is just so)
    if (Date.now() - t < 90e3) window.sayLine?.(markText(st, t));
    for (const h of things) h.wake();
    mark();
  }, Math.max(50, Math.min(2 ** 31 - 1, t - Date.now() + 40)));
}
export const inHand = () => overAt > 0 && performance.now() - overAt < TURN * 1000;
export function press() {
  if (inHand()) return;
  const now = Date.now(), e = ran(st, now);
  if (e !== Infinity) { if (st.cut) return; st = { ...st, cut: now }; } else { overAt = performance.now(); st = { at: now + TURN * 1000 - 120, cut: 0 }; }
  keep(); mark();
  for (const h of things) h.wake();
}
if (typeof window !== 'undefined' && window.addEventListener) {
  mark();
  addEventListener('storage', (e) => { if (e.key === KEY) { try { const s = JSON.parse(e.newValue || 'null'); st = { at: +s?.at || 0, cut: +s?.cut || 0 }; mark(); for (const h of things) h.wake(); } catch { /* not ours */ } } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) mark(); });
  // (from the reader, key H: turned over; pressed while it runs, it says how long; pressed again upon that, it is let run down)
  let toldAt = -1e9;
  window.Hourglass = {
    key() {
      const now = Date.now();
      if (inHand()) return;
      if (ran(st, now) === Infinity) { press(); window.sayLine?.('沙漏翻过来了，每过一刻钟说一声'); toldAt = -1e9; }
      else if (now - toldAt < 6000) { press(); window.sayLine?.('沙漏让它漏完了'); toldAt = -1e9; }
      else { window.sayLine?.(`${tellText(st, now)}（再按一次 H，不计了）`); toldAt = now; }
    },
    press, tell: () => tellText(st, Date.now()), state: () => ({ ...st }), set: (s) => { st = { at: s.at || 0, cut: s.cut || 0 }; overAt = 0; keep(); mark(); for (const h of things) h.wake(); },
  };
}

// ---- the sand: what of a bulb lies under a face, level or a cone about the bulb's axis; the bulb's wall is drawn (its front where the sand lies
// against the glass; through where it does not, its back, and there the face the sight went through). vO: from the neck, in the thing's own mm;
// vB: which bulb (0..7: the lower and the upper of each glass), 8..11 the thread that runs in it. (All one piece that never moves: were the thread
// a thing whose place changed, the picture about it would never come to rest, post.js.)
export const SAND_GLSL = `
#ifdef SAND
uniform vec2 sandAt[8]; uniform vec3 sandUp, sandRun; uniform vec4 sandOn; uniform mat3 sandTurn;
varying vec3 vO; varying float vB;
float sandOver(vec3 p, vec2 s) { return dot(p, sandUp) - s.y * length(p.xy) - s.x; }
// (the normal of its face where the sight, on its way to the back of the glass, comes upon it; none if it does not)
vec3 sandFace(vec3 back, vec3 toEye, vec2 s) {
  vec3 e = toEye * sandTurn, p = back, q = back;            // (its transpose: into the thing's own frame)
  float was = sandOver(p, s), at = -1.0, a;
  // (a heap may stand up before a part of the glass that it does not lie against; what is hollow or level cannot)
  if (was > 0.0 && s.y >= 0.0) discard;
  for (int i = 1; i <= 24; i++) { q = back + e * (float(i) * 1.6); a = sandOver(q, s); if (was <= 0.0 && a > 0.0) at = (float(i) - a / (a - was)) * 1.6; was = a; }
  if (at < 0.0) discard;
  p = back + e * at;
  return normalize(sandTurn * (sandUp - vec3(s.y * p.xy / max(length(p.xy), 1.6), 0.0)));
}
void sandy(inout vec4 c, inout vec3 n, vec3 toEye) {
  int b = int(vB + 0.5);
  if (b > 7) {                                             // (the thread: on, as far down as it has come, not in the heap; its grains going by)
    if (sandOn[b - 8] < 0.5 || -vO.z > sandRun.x || sandOver(vO, sandAt[(b - 8) * 2]) < 0.0) discard;
    c = texture2D(map, vec2(vUv.x, vUv.y + sandRun.y)); return;
  }
  if (gl_FrontFacing) { if (sandOver(vO, sandAt[b]) > 0.0) discard; }
  else { n = sandFace(vO, toEye, sandAt[b]); c.rgb *= vec3(1.1, 0.86, 0.72); }
}
#endif
`;

// the bulb's inside: how wide at h mm from the neck (h 0..LEN)
const LEN = 62, SHAPE = [[0, 1.5], [3, 1.9], [8, 4.4], [15, 9.6], [23, 14.6], [32, 17.5], [41, 17.9], [49, 16.1], [56, 12], [62, 7.6]];
export function wide(h) {
  h = Math.max(0, Math.min(LEN, h));
  const i = Math.min(SHAPE.length - 2, SHAPE.findIndex(([a], k) => k + 1 === SHAPE.length || h <= SHAPE[k + 1][0]));
  const at = (k) => SHAPE[Math.max(0, Math.min(SHAPE.length - 1, k))], slope = (k) => { const a = at(k - 1), b = at(k + 1); return (b[1] - a[1]) / (b[0] - a[0]); };
  const [h0, r0] = SHAPE[i], [h1, r1] = SHAPE[i + 1], d = h1 - h0, t = (h - h0) / d, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * r0 + (t3 - 2 * t2 + t) * d * slope(i) + (3 * t2 - 2 * t3) * r1 + (t3 - t2) * d * slope(i + 1);
}
// points spread evenly through a bulb: how high a share of its sand stands is the share-th of them, by height
let cloud = null;
function points() {
  if (cloud) return cloud;
  const out = [], base = (n, b) => { let f = 1, r = 0; while (n) { f /= b; r += f * (n % b); n = Math.floor(n / b); } return r; };
  for (let n = 1; n < 9000; n++) { const x = (base(n, 2) * 2 - 1) * 18, y = (base(n, 3) * 2 - 1) * 18, h = base(n, 5) * LEN; if (Math.hypot(x, y) < wide(h)) out.push([x, y, h]); }
  return (cloud = out);
}
// (up: the way up in the bulb's own frame, h away from its neck; lean: how the face rises outward from the axis (a hollow) or falls (a heap))
// (few: every sixth of them, for each frame of the turning)
export function heights(up, lean, few = false) {
  const p = points(), n = few ? Math.floor(p.length / 6) : p.length, out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const [x, y, h] = p[few ? i * 6 : i]; out[i] = x * up[0] + y * up[1] + h * up[2] - lean * Math.hypot(x, y); }
  return out.sort();
}
export function levelOf(sorted, share) {
  if (share <= 0) return -1e4;
  const at = share * (sorted.length - 1), i = Math.min(sorted.length - 2, Math.floor(at)), t = at - i;
  const d = sorted[i] * (1 - t) + sorted[i + 1] * t;
  return share < .004 ? sorted[0] - (1 - share / .004) * .6 + (d - sorted[0]) * (share / .004) : d;   // (the last grains: gone down through the neck, not all at once)
}
const HOLLOW = .52, HEAP = -.56;                          // (a hollow over the neck; a heap under it, as steep as sand lies)
const still = new Map();
const standing = (dir, lean) => { const k = `${dir}|${lean.toFixed(3)}`; if (!still.has(k)) { if (still.size > 60) still.clear(); still.set(k, heights([0, 0, dir], lean)); } return still.get(k); };

const PITCH = 46, HZ = 76, LX = 104, LY = 27, PLATE = 11, FOOT = 2.4;   // (from glass to glass; half its height; half a board's length and depth; its thickness; the buttons it stands on)

export function makeHourglass(kit) {
  const { THREE, mat, T: tex, canvas, once, pbrCanvas, host } = kit;
  const g = new THREE.Group(), body = new THREE.Group();
  g.userData.ownShadow = true;
  g.add(body);
  const mesh = (parent, geo, m, order = 4) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; parent.add(o); return o; };
  const X = [-1.5, -.5, .5, 1.5].map((k) => k * PITCH);
  let made = false, disposed = false, was = false;

  // ---------------------------------------------------------------- what it is made of
  const wood = () => once('hourglassWood', () => {
    const c = pbrCanvas('walnut', { w: 512, h: 512, tone: [52, 29, 18], contrast: 1.5 }) || (() => { const [cc, x] = canvas(64, 64, 1); x.fillStyle = 'rgb(66,37,24)'; x.fillRect(0, 0, 64, 64); return cc; })();
    return mat(tex(c, { repeat: true }), { k: .45, lo: .4, gloss: .5, rough: .3, f0: .04, solid: true });
  });
  const brass = () => once('hourglassBrass', () => {
    let c = pbrCanvas('brass', { w: 128, h: 128, tint: [226, 184, 110], tintAlpha: .42, contrast: 1.04 });
    if (!c) { const [cc, x] = canvas(32, 32, 1); x.fillStyle = 'rgb(176,136,70)'; x.fillRect(0, 0, 32, 32); c = cc; }
    const m = mat(tex(c, { repeat: true }), { k: .4, lo: .5, gloss: 1, rough: .24, metal: .75, lift: .06, solid: true }); m.uniforms.tint.value.setScalar(1.2); return m;
  });
  const glass = () => once('hourglassGlass', () => {
    const [c, x] = canvas(4, 4, 1); x.fillStyle = 'rgba(168,188,176,.05)'; x.fillRect(0, 0, 4, 4);
    const m = mat(tex(c), { k: 0, lo: 1, gloss: 1.6, rough: .04, f0: .06, glass: true, blown: true }); m.depthWrite = false; return m;
  });
  const U = { sandOn: { value: new THREE.Vector4() }, sandRun: { value: new THREE.Vector3() }, sandAt: { value: Array.from({ length: 8 }, () => new THREE.Vector2(-1e4, 0)) }, sandUp: { value: new THREE.Vector3(0, 0, 1) }, sandTurn: { value: new THREE.Matrix3() } };
  const grains = () => {
    const [c, x] = canvas(128, 128, 1), d = x.createImageData(128, 128);
    let s = 9; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < d.data.length; i += 4) { const v = .84 + .3 * r(), q = r() < .06 ? .72 : 1; d.data[i] = 226 * v * q; d.data[i + 1] = 166 * v * q; d.data[i + 2] = 112 * v * q; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0);
    return tex(c, { repeat: true });
  };

  // ---------------------------------------------------------------- its pieces
  // (a board, its edge moulded: the outline drawn in by the moulding's own section as it goes up)
  function board() {
    const R = 9, outline = [];
    for (const [cx, cy, a0] of [[LX - R, LY - R, 0], [-LX + R, LY - R, 1], [-LX + R, -LY + R, 2], [LX - R, -LY + R, 3]]) for (let i = 0; i <= 7; i++) { const a = (a0 + i / 7) * Math.PI / 2; outline.push([cx, cy, Math.cos(a), Math.sin(a)]); }
    const rim = [[-1.3, 0], [-.35, .35], [0, 1.2], [0, 6.6], [-.35, 7.1], [-1.5, 7.3], [-1.9, 7.9], [-2.1, 8.9], [-2.9, 9.6], [-3.3, 9.9], [-3.4, PLATE]];
    const pos = [], uv = [], nor = [], idx = [], n = outline.length, at = ([cx, cy, a, b], [o, h]) => [cx + a * (R + o), cy + b * (R + o), h];
    let along = 0; const run = outline.map((p, i) => { const q = outline[(i + n - 1) % n]; along += i ? Math.hypot(p[0] + p[2] * R - q[0] - q[2] * R, p[1] + p[3] * R - q[1] - q[3] * R) : 0; return along; });
    for (let k = 0; k + 1 < rim.length; k++) {
      const [o0, h0] = rim[k], [o1, h1] = rim[k + 1], l = Math.hypot(o1 - o0, h1 - h0), no = (h1 - h0) / l, nh = -(o1 - o0) / l, b = pos.length / 3;
      for (let i = 0; i <= n; i++) { const p = outline[i % n]; for (const q of [rim[k], rim[k + 1]]) { pos.push(...at(p, q)); nor.push(p[2] * no, p[3] * no, nh); uv.push((i === n ? along + 60 : run[i]) / 250, (90 + q[1]) / 250); } }
      for (let i = 0; i < n; i++) { const a = b + i * 2; idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
    }
    for (const [q, up] of [[rim[0], -1], [rim[rim.length - 1], 1]]) {
      const b = pos.length / 3;
      pos.push(0, 0, q[1]); nor.push(0, 0, up); uv.push(.5, .2);
      for (const p of outline) { const v = at(p, q); pos.push(...v); nor.push(0, 0, up); uv.push(.5 + v[0] / 250, .2 + v[1] / 250); }
      for (let i = 0; i < n; i++) { const a = b + 1 + i, c = b + 1 + (i + 1) % n; idx.push(b, ...(up > 0 ? [a, c] : [c, a])); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    return geo.translate(0, 0, -HZ + FOOT);
  }
  const lathe = (pts, n = 28) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), n).rotateX(Math.PI / 2);
  // (several of one stuff as one piece, and the same again on the other side of the middle, turned half round)
  function joined(list, twice = false) {
    const all = twice ? [...list, ...list.map((q) => q.clone().rotateX(Math.PI))] : list, pos = [], nor = [], uv = [], idx = [];
    for (const q of all) {
      const b = pos.length / 3, P = q.attributes.position, I = q.index;
      for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(q.attributes.normal.getX(i), q.attributes.normal.getY(i), q.attributes.normal.getZ(i)); uv.push(q.attributes.uv.getX(i), q.attributes.uv.getY(i)); }
      for (let i = 0; i < (I ? I.count : P.count); i++) idx.push(b + (I ? I.getX(i) : i));
      q.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    return geo;
  }
  const label = () => {                                   // (engraved brass let into the board's edge under each glass)
    const w = 13, h = 4.6, [c, x] = canvas(w * 4, h, 24);
    ['¼', '½', '¾', '1'].forEach((t, i) => {
      const f = x.createLinearGradient(0, 0, 0, h); f.addColorStop(0, '#c9a25c'); f.addColorStop(1, '#93692e'); x.fillStyle = f; x.fillRect(i * w, 0, w, h);
      x.strokeStyle = 'rgba(66,40,12,.7)'; x.lineWidth = .16; x.strokeRect(i * w + .5, .5, w - 1, h - 1);
      x.fillStyle = '#2c1a08'; x.font = '700 5px Baskerville, Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, (i + .5) * w, h / 2 + .15);
    });
    const list = X.map((cx, i) => {
      const geo = new THREE.PlaneGeometry(w, h).rotateX(Math.PI / 2).translate(cx, -LY - .12, -HZ + FOOT + 3.9), uv = geo.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setXY(j, (i + uv.getX(j)) / 4, 1 - uv.getY(j));
      return geo;
    });
    const m = mat(tex(c), { k: .4, lo: .5, gloss: .7, rough: .3, metal: .5, solid: true });
    return mesh(body, joined(list, true), m);
  };

  let sand = null;
  function need() {
    if (made) return false;
    made = true;
    const inner = HZ - FOOT - PLATE;                       // (from the middle to a board's inner face)
    mesh(body, joined([board()], true), wood());
    const buttons = [-1, 1].flatMap((a) => [-1, 1].map((b) => lathe([[0, 0], [4.6, 0], [5.2, .8], [4.8, 1.9], [3.9, FOOT + .3]], 20).translate(a * (LX - 11), b * (LY - 9), -HZ)));
    const cups = X.map((cx) => lathe([[13.4, 0], [13.4, 1.2], [12.4, 1.7], [12.6, 2.6], [11.6, 3.4], [10.2, 3.6]], 32).translate(cx, 0, -inner));
    // (the pillars, turned: rings at the foot, a long swelling, a knop at the middle, the same above it)
    const half = [[4.3, 0], [4.3, 1.4], [3.2, 1.9], [3.5, 3], [2.5, 3.8], [1.9, 5.6], [2.2, 14], [2.9, 27], [2.7, 34], [1.9, 47], [1.8, 52], [2.9, 53], [2.9, 54.2], [2, 55], [2.3, 57], [3.9, 60], [4.2, inner]];
    const pillar = lathe([...half.map(([r, h]) => [r, h - inner]), ...half.slice(0, -1).reverse().map(([r, h]) => [r, inner - h])], 20);
    const pillars = [-2, -1, 0, 1, 2].map((k) => pillar.clone().translate(k * PITCH, 0, 0)); pillar.dispose();
    mesh(body, joined([...joinedPair(buttons), ...joinedPair(cups), ...pillars]), brass());
    label();
    // the glasses: each blown in one, its wall a little out from the sand
    const N = 40, out = Array.from({ length: N * 2 + 1 }, (_, i) => { const h = (i - N) / N; return [wide(Math.abs(h) * LEN) + .75, h * (inner - .4)]; });
    mesh(body, joined(X.map((cx) => lathe(out, 40).translate(cx, 0, 0))), glass(), 6);
    // the sand: each bulb's inside, all as one
    const walls = [], b = [], o = [];
    X.forEach((cx, i) => {
      for (const up of [1, 0]) {
        const pts = Array.from({ length: N + 1 }, (_, k) => { const h = up ? k / N * LEN : (1 - k / N) * LEN; return [Math.max(.01, wide(h) - .1), up ? h : -h]; });
        // (shut at the neck too: a sight through it found no back to the bulb, and a black slit in the sand)
        if (up) { pts.push([.01, LEN]); pts.unshift([.01, 0]); } else { pts.unshift([.01, -LEN]); pts.push([.01, 0]); }
        const q = lathe(pts, 40), P = q.attributes.position, uv = q.attributes.uv;
        for (let k = 0; k < P.count; k++) { b.push(i * 2 + up); o.push(P.getX(k), P.getY(k), P.getZ(k)); uv.setXY(k, uv.getX(k) * 4, P.getZ(k) / 26); }
        walls.push(q.translate(cx, 0, 0));
      }
    });
    X.forEach((cx, i) => {
      const q = lathe([[.95, -LEN], [.6, -30], [.5, 1]], 10), P = q.attributes.position, uv = q.attributes.uv;
      for (let k = 0; k < P.count; k++) { b.push(8 + i); o.push(P.getX(k), P.getY(k), P.getZ(k)); uv.setXY(k, uv.getX(k) * .3, P.getZ(k) / 90); }
      walls.push(q.translate(cx, 0, 0));
    });
    const geo = joined(walls);
    geo.setAttribute('aB', new THREE.Float32BufferAttribute(b, 1)); geo.setAttribute('aO', new THREE.Float32BufferAttribute(o, 3));
    const sandM = mat(once('hourglassGrains', grains), { k: .5, lo: .4, solid: true, side: THREE.DoubleSide, sand: U });
    sand = mesh(body, geo, sandM, 3);
    sand.onBeforeRender = () => { if (!was) settle(); };   // (wherever it is drawn, it has the sand of that moment)
    g.add(shadow.mesh);
    pose(); settle(); shade();
    return true;
  }
  const joinedPair = (list) => [...list, ...list.map((q) => q.clone().rotateX(Math.PI))];

  // ---------------------------------------------------------------- where the sand is, where the frame is
  const way = () => (overAt ? clamp01((performance.now() - overAt) / 1000 / TURN) : 1);
  const _m = new THREE.Matrix4();
  function pose() {
    const p = way(), c = p < 1 ? carried(p) : { up: 0, turn: 0 };
    body.position.z = HZ + c.up; body.rotation.x = c.turn; body.updateMatrix();
    if (kit.rec?.()) { _m.makeRotationZ(kit.rec().yaw).multiply(new THREE.Matrix4().makeRotationX(c.turn)); U.sandTurn.value.setFromMatrix4(_m); }
    U.sandUp.value.set(0, Math.sin(c.turn), Math.cos(c.turn));
  }
  function settle() {
    if (!made) return;
    const p = way(), e = ran(st, Date.now()), at = U.sandAt.value;
    if (p < 1) {                                          // (in hand: all of it in what was the lower bulb, its face level, whichever way that is)
      const { turn } = carried(p), lean = HEAP * (1 - part(p, .1, .32));
      const flat = heights([0, Math.sin(turn), -Math.cos(turn)], lean, true);
      X.forEach((_, i) => { at[i * 2].set(levelOf(flat, FULL * RUNS[i] / HOUR), lean); at[i * 2 + 1].set(-1e4, 0); });
      U.sandOn.value.set(0, 0, 0, 0);
      return;
    }
    // (begun to run: the level face falls in over the neck)
    const sunk = HOLLOW * (e === Infinity ? 1 : Math.round(part(e, 0, 5) * 40) / 40), up = standing(1, sunk), low = standing(-1, HEAP);
    X.forEach((_, i) => {
      const a = above(i, e), share = FULL * RUNS[i] / HOUR, top = levelOf(low, share * (1 - a));
      at[i * 2 + 1].set(levelOf(up, share * a), sunk); at[i * 2].set(top, HEAP);
      U.sandOn.value.setComponent(i, a > 0 && e > 0 ? 1 : 0);
    });
    U.sandRun.value.set(st.cut || e > 2 ? 1e3 : 90 * e * e, Math.random(), 0);
  }

  // ---------------------------------------------------------------- its shadow
  const L = { room: new THREE.Vector3(-.4, -.5, .75), lamp: null };
  const shadow = makeSolidShadow(kit, 11 + 8);
  const box = (x0, x1, y, z0, z1) => [x0, x1].flatMap((x) => [-y, y].flatMap((yy) => [z0, z1].map((z) => new THREE.Vector3(x, yy, z))));
  const inner_ = HZ - FOOT - PLATE;
  const frame = [box(-LX, LX, LY, -HZ + FOOT, -inner_), box(-LX, LX, LY, inner_, HZ - FOOT), ...[-2, -1, 0, 1, 2].map((k) => box(k * PITCH - 2.6, k * PITCH + 2.6, 2.6, -inner_, inner_))];
  const round = (r, h, n = 8) => Array.from({ length: n }, (_, i) => [Math.cos(i * 2 * Math.PI / n) * r, Math.sin(i * 2 * Math.PI / n) * r, h]);
  const rings = Array.from({ length: 11 }, (_, k) => round(wide(k * LEN / 10), k * LEN / 10)).flat();
  const bulbs = X.map((cx) => [...round(16, -50), ...round(16, 50)].map(([x, y, z]) => new THREE.Vector3(x + cx, y, z)));
  function shade() {
    if (!made) return;
    const up = U.sandUp.value, solids = [...frame.map((pts) => ({ pts })), ...bulbs.map((pts) => ({ pts, faint: .16 }))];
    X.forEach((cx, i) => {
      for (const k of [1, 0]) {
        const s = U.sandAt.value[i * 2 + k], pts = s.x < -1e3 ? [] : rings.map(([x, y, h]) => [x, y, k ? h : -h]).filter(([x, y, z]) => x * up.x + y * up.y + z * up.z - s.y * Math.hypot(x, y) <= s.x + 1.5);
        solids.push(pts.length > 8 ? { pts: pts.map(([x, y, z]) => new THREE.Vector3(x + cx, y, z)), faint: .8 } : null);
      }
    });
    const to = (v) => v.clone().applyMatrix4(body.matrix);
    const p = way(), stands = p >= 1 || body.position.z - HZ < .5;
    shadow.set(solids.map((s) => s && { ...s, pts: s.pts.map(to) }), stands ? [[-LX, -LY], [LX, -LY], [LX, LY], [-LX, LY]] : [[0, 0], [.1, 0], [0, .1]], L.room, L.lamp);
  }

  let shadeAt = 0, rushed = false;
  function step() {
    if (!made || disposed) return false;
    const over = way() < 1, rushing = st.cut > 0 && ran(st, Date.now()) !== Infinity, now = performance.now();
    if (over || was) { pose(); settle(); shade(); }
    else if (rushing || rushed || now - shadeAt > 5000) { settle(); shade(); shadeAt = now; }
    if (was && !over) overAt = 0;
    was = over; rushed = rushing;
    return over || rushing;
  }
  const api = {
    g, need, step, tip: () => tellText(st, Date.now()), open: press, wanted: () => false, close: (then) => then?.(), state: () => null, restore() {},
    wake: () => { if (made && !disposed) { was = was || way() < 1; host.wake?.(); } },
    // (the frame standing, in its own mm: pressed anywhere on it, not only at its foot)
    stands: () => [new THREE.Vector3(-LX, -LY, 0), new THREE.Vector3(LX, LY, 2 * HZ)],
    probe: () => ({ way: way(), at: U.sandAt.value.map((v) => [v.x, v.y]), turn: body.rotation.x, up: body.position.z - HZ, ran: ran(st, Date.now()) }),
    dispose() { disposed = true; things.delete(api); },
  };
  g.userData.setLight = (room, lamp) => { L.room.copy(room); L.lamp = lamp ? lamp.clone() : null; if (made) { pose(); shade(); } };
  things.add(api);
  return api;
}
