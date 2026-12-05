// What makes the study's things look made of what they are: the room as polished things mirror it
// (a papered wall behind, a dim warm ceiling, a tall sash window up to the left in front, a cool
// light off to the right, the lamp), a surface's grain raised a little so the light catches it, and
// the woods themselves, grown from noise: the grain wandering, the broad ribbons of mahogany that
// turn from light to dark, the pores drawn out along it. Shared by book.js's materials, the table
// and desklamp.js. World coordinates: x right, y back (away from you at the study), z up.

// GLSL: after the lamp's (lamp.js, lampAt). camPos: the eye; camOrtho: 1 looking square down on the
// reader (nothing mirrored there: the reader shows none); studyTint: the room's light as the day
// goes by; envSky: the sky in the study's window ahead, mirrored (both set by book.js: at the reader
// white and none, so nothing changes there)
export const ROOM_GLSL = `
uniform vec3 camPos; uniform float camOrtho;
uniform vec3 studyTint, envSky;
vec3 studyEnv(vec3 r, float rough) {
  vec3 c = mix(vec3(0.05, 0.03, 0.026), vec3(0.22, 0.18, 0.14), smoothstep(-0.45, 0.85, r.z));
  c = mix(c, vec3(0.06, 0.08, 0.075), smoothstep(0.45, 0.95, r.y) * (1.0 - abs(r.z)));
  // (the window: its panes and the bars between them, softer in a rough surface)
  vec3 w = vec3(-0.5604, -0.6985, 0.4455), a = vec3(0.7800, -0.6258, 0.0), b = cross(a, w);
  float d = dot(r, w);
  if (d > 0.0) {
    vec2 q = vec2(dot(r, a), dot(r, b)) / d;
    float s = 0.025 + rough * 0.55;
    float pane = (1.0 - smoothstep(0.24 - s, 0.24 + s, abs(q.x))) * (1.0 - smoothstep(0.44 - s, 0.44 + s, abs(q.y)));
    float bars = max(1.0 - smoothstep(0.008, 0.008 + s * 0.6, abs(q.x)), 1.0 - smoothstep(0.008, 0.008 + s * 0.6, abs(q.y - 0.08)));
    c += vec3(1.1, 1.03, 0.92) * pane * (1.0 - 0.65 * bars) * (1.55 - rough);
    c += vec3(0.32, 0.28, 0.22) * pow(d, mix(24.0, 5.0, rough));
  }
  c += vec3(0.4, 0.34, 0.25) * pow(max(dot(r, vec3(0.18, 0.5, 0.847)), 0.0), mix(14.0, 3.0, rough)) * 0.55;   // (a skylight, high at the back)
  vec3 f = vec3(0.8956, -0.2634, 0.3582);
  c += vec3(0.42, 0.48, 0.62) * pow(max(dot(r, f), 0.0), mix(80.0, 5.0, rough)) * 0.55;
  c *= studyTint;
  // (the study's own window ahead over the desk: its three lights, the transom, the sky in them)
  vec3 w2 = vec3(0.0, 0.906, 0.423), b2 = vec3(0.0, -0.423, 0.906);
  float d2 = dot(r, w2);
  if (d2 > 0.0) {
    vec2 q = vec2(r.x, dot(r, b2)) / d2;
    float s = 0.02 + rough * 0.5;
    float pane = (1.0 - smoothstep(0.43 - s, 0.43 + s, abs(q.x))) * (1.0 - smoothstep(0.3 - s, 0.3 + s, abs(q.y)));
    float bars = max(1.0 - smoothstep(0.012, 0.012 + s * 0.6, abs(abs(q.x) - 0.178)), 1.0 - smoothstep(0.012, 0.012 + s * 0.6, abs(q.y - 0.16)));
    c += envSky * (pane * (1.0 - 0.6 * bars) * (1.35 - rough) + 0.12 * pow(d2, mix(18.0, 4.0, rough)));
  }
  return c;
}
// the way to the eye from p
vec3 toEye(vec3 p) { return normalize(mix(camPos - p, vec3(0.0, 0.0, 1.0), camOrtho)); }
// the room mirrored at p of normal n (f0 how it mirrors head on, a metal's own colour; more at a
// glance: F)
vec3 sheen(vec3 p, vec3 n, vec3 f0, float rough, out vec3 F) {
  vec3 v = toEye(p);
  float nv = dot(n, v);
  if (nv < 0.04) { n = normalize(n + v * (0.04 - nv)); nv = max(dot(n, v), 0.001); }
  F = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - min(nv, 1.0), 5.0);
  return F * studyEnv(reflect(-v, n), rough);
}
// what its polish adds at a point p of normal n: the room mirrored, and the lamp's glint
vec3 polish(vec3 p, vec3 n, vec3 f0, float rough) {
  // (where it turns much within a pixel, a thin bead or rim, mirrored duller, as the pixel takes all
  // its turns together: else their glints flashed on and off as the head moved)
  vec3 tx = dFdx(n), ty = dFdy(n);
  rough = min(1.0, sqrt(rough * rough + min(0.18, 0.5 * (dot(tx, tx) + dot(ty, ty)))));
  vec3 F, c;
  c = sheen(p, n, f0, rough, F);
  vec3 v = toEye(p);
  float nv = dot(n, v);
  if (nv < 0.04) { n = normalize(n + v * (0.04 - nv)); nv = max(dot(n, v), 0.001); }
  if (lampS.w > 0.5) {
    vec3 pw = vec3(p.x, -p.y, p.z), lw = normalize(lampS.xyz - pw), l = vec3(lw.x, -lw.y, lw.z), h = normalize(l + v);
    float nl = max(dot(n, l), 0.0), nh = max(dot(n, h), 0.0), a2 = max(rough * rough, 0.05);
    a2 *= a2;
    float q = nh * nh * (a2 - 1.0) + 1.0, D = a2 / (3.14159 * q * q);
    // (the bulb seen only into the shade's mouth: behind it, only the dark enamel)
    float into = smoothstep(0.0, 0.45, dot(-lw, lampD));
    c += lampTint * F * min(D * 0.25 / max(nv, 0.3), 10.0) * nl * sqrt(lampAt(pw, lw)) * into * 1.6;
  }
  return c;
}
// the surface's grain raised by h (world px) where its picture says, its normal turned to match
vec3 raised(vec3 p, vec3 n, float h) {
  vec3 dx = dFdx(p), dy = dFdy(p), r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;

// a bound book's leather and the gold tooled in it, as it takes the light (the shelf's books and the
// one on the desk the same: nothing changes as one is taken)
export const LEATHER = { gloss: 0.75, rough: 0.46, f0: 0.035, gild: 1 };

// ------------------------------------------------------------------ woods
// (value noise on a lattice that repeats every px, py: what is grown from it tiles without a seam)
const hash = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
function noise(u, v, px, py, s) {
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  const ax = fx * fx * (3 - 2 * fx), ay = fy * fy * (3 - 2 * fy);
  const X0 = ((x0 % px) + px) % px, X1 = (X0 + 1) % px, Y0 = ((y0 % py) + py) % py, Y1 = (Y0 + 1) % py;
  const a = hash(X0, Y0, s), b = hash(X1, Y0, s), c = hash(X0, Y1, s), d = hash(X1, Y1, s);
  return a + (b - a) * ax + (c - a) * ay + (a - b - c + d) * ax * ay;
}
// a plank's face, w x h px of it (its grain along w, or along h when `along` is 'h'): colour base,
// seed; figure: how strong its ribbons, rings: how many growth lines across it
export function woodCanvas(w, h, base, seed, { along = 'w', figure = 1, rings = 22 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), img = x.createImageData(w, h), d = img.data;
  const L = along === 'w' ? w : h, A = along === 'w' ? h : w;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const u = (along === 'w' ? i : j) / L, v = (along === 'w' ? j : i) / A;
      const wander = noise(u * 3, v * 2, 3, 2, seed) * 2 - 1, kink = noise(u * 7, v * 9, 7, 9, seed + 1);
      const g = v * rings + wander * 2.2 + kink * 0.9 + noise(u * 23, v * 31, 23, 31, seed + 2) * 0.25;
      const t = g - Math.floor(g), line = Math.pow(t, 5) * (0.55 + 0.45 * noise(u * 2, Math.floor(g) * 0.37, 2, 4096, seed + 3));
      const ribbon = noise(u * 2 + noise(u * 5, v * 4, 5, 4, seed + 4) * 0.6, v * 7 + wander, 2, 7, seed + 5);
      const flame = noise(u * 38 + wander * 3, v * 5, 38, 5, seed + 6);
      const pore = noise(u * L / 7, v * A / 1.6, Math.max(1, Math.round(L / 7)), Math.max(1, Math.round(A / 1.6)), seed + 7);
      const k = 0.8 + figure * (0.46 * (ribbon - 0.5) + 0.16 * (flame - 0.5) * ribbon) - 0.3 * line
        - 0.26 * Math.max(0, pore - 0.7) / 0.3 + 0.07 * (noise(u * 90, v * 60, 90, 60, seed + 8) - 0.5);
      const p = (j * w + i) * 4, warm = 0.5 + figure * (ribbon - 0.5);
      d[p] = Math.max(0, Math.min(255, base[0] * k * (1 + 0.1 * warm)));
      d[p + 1] = Math.max(0, Math.min(255, base[1] * k * (1 + 0.02 * warm)));
      d[p + 2] = Math.max(0, Math.min(255, base[2] * k * (1 - 0.08 * warm)));
      d[p + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}
