// The crystals on the desk and on the window sill: two of the regular star polyhedra (Kepler's and
// Poinsot's) cut in a crystal of high index and strong dispersion. The great stellated dodecahedron
// {5/2, 3}, twelve pentagram faces drawn out into twenty spikes, stands beyond the lamp on an
// ebonised foot; the small one {5/2, 5}, twelve spikes, on the sill against the window.
//
// Each drawn by following the sight back from the eye: in at the face seen (part of the light thrown
// back off it), bent, and on through the star from face to face, mirrored inside wherever it meets
// one too aslant to get out, and where it can get out letting its part go, each colour bent by its
// own index, so that what leaves goes six ways: its fire. What is out there is the room as seen from
// where the crystal stands (a cube picture taken there), and what shines in it far brighter than a
// picture holds: the window and the sun or the moon in it, the candles, the lamp's bulb. Where a face
// shines bright enough the eye spreads it into a star of rays. And the light it sends on: its shadow
// and the coloured caustics about its foot, traced from the lamp (or the room's window) through it.
//
// World coordinates are three's (shelf.js): its mm (X across, Y to the window, Z up off the desk)
// scaled by S, so directions in the one are directions in the other.
import * as THREE from './vendor/three.module.js';
import { ROOM } from './chamber.js?v=1798096228';
import { along, roomLight } from './daytime.js?v=1798096228';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ the solids
const PHI = (1 + Math.sqrt(5)) / 2;
const sub = (a, b) => a.map((v, i) => v - b[i]);
const times = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => times(a, 1 / Math.hypot(...a));
const cyc = (v) => [v, [v[2], v[0], v[1]], [v[1], v[2], v[0]]];
// a star as a core with a pyramid on each of its faces, its tips 1 from the middle: 'great', the
// icosahedron with twenty three-sided spikes; 'small', the dodecahedron with twelve five-sided ones.
// Their sides' edges as long as the golden ratio times their bases': they lie by fives (or threes)
// in the twelve planes of the pentagrams
export function star(kind) {
  const ico = [], dod = [];
  for (const a of [-1, 1]) for (const b of [-PHI, PHI]) ico.push(...cyc([0, a, b]));
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) dod.push([a, b, c]);
  for (const a of [-1 / PHI, 1 / PHI]) for (const b of [-PHI, PHI]) dod.push(...cyc([0, b, a]));
  const [corners, dirs, K] = kind === 'great' ? [ico, dod, 3] : [dod, ico, 5];
  // (the core's faces by pairs: half of them, then their opposites in the same order)
  const up = ([x, y, z]) => z > 1e-9 || (Math.abs(z) < 1e-9 && (y > 1e-9 || (Math.abs(y) < 1e-9 && x > 0)));
  const half = dirs.map(norm).filter(up), normals = [...half, ...half.map((n) => times(n, -1))];
  const sides = [], tris = [];
  let rc = 0, rs = 0;
  normals.forEach((n, spike) => {
    const best = Math.max(...corners.map((v) => dot(norm(v), n)));
    const face = corners.filter((v) => dot(norm(v), n) > best - 1e-6).map(norm);
    const a0 = norm(sub(face[0], times(n, dot(face[0], n)))), a1 = cross(n, a0);
    face.sort((p, q) => Math.atan2(dot(p, a1), dot(p, a0)) - Math.atan2(dot(q, a1), dot(q, a0)));
    const edge = Math.hypot(...sub(face[0], face[1])), rin = dot(face[0], n), rf = Math.sqrt(1 - rin * rin);
    const h = Math.sqrt((PHI * edge) ** 2 - rf * rf), s = 1 / (rin + h);   // (the core's circumradius)
    rc = rin * s;
    const tip = n, ms = [];
    for (let k = 0; k < K; k++) {
      let A = times(face[k], s), B = times(face[(k + 1) % K], s), m = norm(cross(sub(A, tip), sub(B, tip)));
      if (dot(m, tip) < 0) { [A, B] = [B, A]; m = times(m, -1); }
      rs = dot(m, tip);
      ms.push(m);
      tris.push({ v: [tip, A, B], n: m, spike });
    }
    sides.push(ms);
  });
  // (across each edge of a face, the face on the other side of it; and the face's altitudes)
  const same = (p, q) => Math.hypot(...sub(p, q)) < 1e-6;
  for (const t of tris) {
    t.next = [0, 1, 2].map((i) => {
      const a = t.v[(i + 1) % 3], b = t.v[(i + 2) % 3];
      const o = tris.find((u) => u !== t && u.v.some((p) => same(p, a)) && u.v.some((p) => same(p, b)));
      return o ? o.n : t.n;
    });
    t.alt = [0, 1, 2].map((i) => { const a = t.v[(i + 1) % 3], b = t.v[(i + 2) % 3]; return Math.hypot(...cross(sub(t.v[i], a), sub(b, a))) / Math.hypot(...sub(b, a)); });
  }
  return { kind, K, N: normals.length, normals, sides, rc, rs, tris };
}
// (the way down, of the way it rests: the great one on five of its tips, the small one on three)
const restOf = (kind) => norm(kind === 'great' ? [0, 1, PHI] : [1, 1, 1]);
const RESTS = .794654;                                  // (its middle over what it rests on, tips 1)

function geometry(g) {
  const n = g.tris.length * 3, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), bary = new Float32Array(n * 3);
  const alt = new Float32Array(n * 3), next = [0, 1, 2].map(() => new Float32Array(n * 3)), spike = new Float32Array(n);
  g.tris.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      const j = i * 3 + k;
      pos.set(t.v[k], j * 3); nor.set(t.n, j * 3); bary.set([k === 0, k === 1, k === 2].map(Number), j * 3);
      alt.set(t.alt, j * 3); next.forEach((a, e) => a.set(t.next[e], j * 3)); spike[j] = t.spike;
    }
  });
  const geo = new THREE.BufferGeometry();
  const att = (name, a, size = 3) => geo.setAttribute(name, new THREE.BufferAttribute(a, size));
  att('position', pos); att('normal', nor); att('aBary', bary); att('aAlt', alt);
  next.forEach((a, e) => att('aN' + e, a)); att('aSpike', spike, 1);
  return geo;
}

// ------------------------------------------------------------------ the light through it (GLSL)
const f = (x) => (Math.abs(x) < 1e-12 ? '0.0' : x.toFixed(8));
const v3 = (v) => `vec3(${v.map(f).join(', ')})`;
// the six colours the light is followed in, and each its index (a Cauchy law: 2.15 in the red, 2.30
// in the violet — higher and far more dispersive than glass, so that its fire is strong)
const WAVES = [.63, .595, .562, .53, .49, .455];
const IOR = WAVES.map((l) => 1.9737 + .0685 / (l * l)), NMID = 2.2;
const HUES = [[.9, 0, .02], [.8, .28, 0], [.35, .8, 0], [0, .95, .15], [0, .45, .65], [.18, .02, 1]];
const SUM = [0, 1, 2].map((c) => HUES.reduce((a, h) => a + h[c], 0));
const TINTS = HUES.map((h) => h.map((v, c) => v / SUM[c]));
const starGLSL = (g) => `
#define NF ${g.N}
#define NS ${g.K}
const float RC = ${f(g.rc)}, RS = ${f(g.rs)}, NMID = ${f(NMID)};
const vec3 CORE[NF] = vec3[NF](${g.normals.map(v3).join(', ')});
const vec3 SIDE[NF * NS] = vec3[NF * NS](${g.sides.flat().map(v3).join(', ')});
const float IOR[6] = float[6](${IOR.map(f).join(', ')});
const vec3 TINT[6] = vec3[6](${TINTS.map(v3).join(', ')});
// the light's part thrown back at a face (unpolarised), meeting it at cos ci from the side of index
// n1, eta = n1 / n2
float fresnel(float ci, float eta) {
  float s2 = eta * eta * (1.0 - ci * ci);
  if (s2 >= 1.0) return 1.0;
  float ct = sqrt(1.0 - s2), rs = (eta * ci - ct) / (eta * ci + ct), rp = (ci - eta * ct) / (ci + eta * ct);
  return 0.5 * (rs * rs + rp * rp);
}
// from p inside the star (cell: the spike it is in, -1 the core) on along d to the next face of its
// surface: p moved there, cell the spike; returns that face's outward normal
vec3 march(inout vec3 p, vec3 d, inout int cell) {
  for (int hop = 0; hop < 3; hop++) {
    if (cell < 0) {                                    // (across the core, into a spike)
      float best = 1e5; int k0 = 0;
      for (int k = 0; k < NF / 2; k++) {
        float dn = dot(CORE[k], d);
        if (abs(dn) > 1e-6) {
          float t = (RC - sign(dn) * dot(CORE[k], p)) / abs(dn);
          if (t < best) { best = t; k0 = dn > 0.0 ? k : k + NF / 2; }
        }
      }
      p += d * max(best, 0.0); cell = k0;
    }
    float dn = dot(CORE[cell], d), best = 1e5; int face = -1;
    if (dn < -1e-6) best = (RC - dot(CORE[cell], p)) / dn;   // (back out through its base)
    for (int j = 0; j < NS; j++) {
      vec3 m = SIDE[cell * NS + j];
      float md = dot(m, d);
      if (md > 1e-6) { float t = (RS - dot(m, p)) / md; if (t < best) { best = t; face = j; } }
    }
    p += d * max(best, 0.0);
    if (face >= 0) return SIDE[cell * NS + face];
    cell = -1;
  }
  return normalize(p);
}`;

const VS = `
attribute vec3 aBary, aAlt, aN0, aN1, aN2;
attribute float aSpike;
centroid varying vec3 vL, vW, vBary;
flat varying vec3 vGN, vAlt, vN0, vN1, vN2;
flat varying float vSpike;
void main() {
  vL = position; vBary = aBary; vGN = normal; vAlt = aAlt; vN0 = aN0; vN1 = aN1; vN2 = aN2; vSpike = aSpike;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const NSPOT = 13;
// the room behind the reader, which the picture taken from the crystal leaves empty, and the window
// there (behind and to the left, as the room's light comes)
const BW = norm([-.55, -.72, .42]), BA = norm(cross(BW, [0, 0, 1])), BB = cross(BA, BW);
const fsCrystal = (g) => `
uniform vec3 camPos; uniform float camOrtho;
uniform mat3 uRot;                                     // its own frame's ways into the world's
uniform samplerCube uEnv;
uniform vec3 uCtr, uTint, uBack;                       // its middle (mm); the room's light; the window behind
uniform vec4 uWin; uniform float uWinY, uWinK;         // the window ahead: x0 x1 z0 z1 at Y; how bright over the picture
uniform vec4 uSpot[${NSPOT}]; uniform vec3 uSpotCol[${NSPOT}]; uniform int uSpots;
uniform float uHdr, uCut, uExpo;                       // (drawn for the glare: what is brighter than uCut)
uniform int uSights;
centroid varying vec3 vL, vW, vBary;
flat varying vec3 vGN, vAlt, vN0, vN1, vN2;
flat varying float vSpike;
${starGLSL(g)}
float within(float x, float a, float b) { return smoothstep(a - 0.012, a + 0.012, x) * (1.0 - smoothstep(b - 0.012, b + 0.012, x)); }
vec3 backdrop(vec3 d) {
  vec3 c = mix(vec3(0.40, 0.37, 0.27), vec3(0.2, 0.13, 0.08), smoothstep(-0.02, -0.08, d.z));   // (paper, wainscot)
  c = mix(c, vec3(0.45, 0.41, 0.31), smoothstep(0.4, 0.48, d.z));                               // (frieze)
  c = mix(c, vec3(0.6, 0.56, 0.47), smoothstep(0.6, 0.72, d.z));                                // (ceiling)
  c = mix(c, vec3(0.13, 0.08, 0.06), smoothstep(-0.55, -0.7, d.z));                             // (floor)
  float az = atan(d.x, -d.y);                          // (round from straight behind, to the right +)
  // (a bookcase behind to the right, its books in their rows; a door to the left, panelled dark;
  // two pictures in gilt frames between)
  float row = floor((d.z + 0.5) / 0.16), spine = floor(az * 47.0 + row * 7.0);
  vec3 books = mix(vec3(0.12, 0.07, 0.05), 0.08 + 0.34 * fract(sin(spine * vec3(12.9, 78.2, 37.7)) * 4375.85) * vec3(1.0, 0.55, 0.4),
    within(fract((d.z + 0.5) / 0.16), 0.12, 0.8));
  c = mix(c, books, within(az, 0.5, 1.2) * within(d.z, -0.5, 0.3));
  c = mix(c, vec3(0.17, 0.1, 0.07) * (1.0 + 0.5 * within(fract(d.z * 3.4), 0.06, 0.1)), within(az, -1.45, -1.12) * within(d.z, -0.75, 0.34));
  for (int i = 0; i < 2; i++) {
    float a0 = i == 0 ? -0.28 : 0.12, z0 = i == 0 ? 0.08 : 0.14;
    float frame = within(az, a0, a0 + 0.26) * within(d.z, z0, z0 + 0.22), art = within(az, a0 + 0.03, a0 + 0.23) * within(d.z, z0 + 0.03, z0 + 0.19);
    c = mix(c, vec3(0.72, 0.55, 0.26), frame - art);
    c = mix(c, mix(vec3(0.17, 0.19, 0.13), vec3(0.45, 0.52, 0.6), smoothstep(z0 + 0.09, z0 + 0.13, d.z + 0.02 * sin(az * 40.0))), art);
  }
  c *= 0.82 + 0.18 * sin(d.x * 11.0 + 0.7) * sin(d.y * 8.0 + 1.3) + 0.08 * sin(d.x * 31.0 + d.z * 23.0);
  // (overhead, coffered: deep dark wells between pale ribs, and the white of a plaster rose: what a
  // cut crystal looked down into gives back is these, bright against dark, not one even tone)
  float up = smoothstep(0.55, 0.75, d.z);
  if (up > 0.0) {
    vec2 q = d.xy / max(d.z, 0.4) * 5.2 + 0.31;
    vec2 g = abs(fract(q) - 0.5);
    float rib = smoothstep(0.3, 0.36, max(g.x, g.y)), well = 1.0 - smoothstep(0.12, 0.2, max(g.x, g.y));
    float rose = 1.0 - smoothstep(0.06, 0.1, length(d.xy - vec2(0.12, -0.18)));
    c = mix(c, c * (0.3 + 1.25 * rib - 0.2 * well) + rose, up);
  }
  return pow(clamp(c * uTint, 0.0, 1.0), vec3(2.2));
}
// the light coming from the way d (world), linear, and far brighter than the picture where it shines
vec3 envLight(vec3 d) {
  vec4 s = textureLod(uEnv, d, 0.6);
  vec3 c = pow(s.rgb, vec3(2.2));
  if (s.a < 0.996) c += (1.0 - s.a) * backdrop(d);   // (worked out only where it shows: it is not cheap)
  // (what shines at all in the room, shining the more: a picture holds no more than white)
  c *= uExpo * (1.0 + 1.6 * max(dot(c, vec3(0.3, 0.6, 0.1)) - 0.18, 0.0));
  if (d.y > 0.05) {                                    // (the window ahead: the sky in it, bright)
    vec2 h = uCtr.xz + d.xz * ((uWinY - uCtr.y) / d.y);
    float wr = 0.5 * (uWin.y - uWin.x);                 // (round-headed)
    float in_ = (1.0 - smoothstep(wr - 30.0, wr, length(vec2(h.x - 0.5 * (uWin.x + uWin.y), max(0.0, h.y - uWin.w + wr))))) * smoothstep(uWin.z, uWin.z + 30.0, h.y);
    c *= 1.0 + uWinK * in_ * smoothstep(0.12, 0.45, dot(c, vec3(0.3, 0.6, 0.1)));
  }
  float bd = dot(d, ${v3(BW)});
  if (bd > 0.5) {                                      // (the window behind the reader, its bars)
    vec2 q = vec2(dot(d, ${v3(BA)}), dot(d, ${v3(BB)})) / bd;
    float pane = (1.0 - smoothstep(0.155, 0.165, abs(q.x))) * (1.0 - smoothstep(0.275, 0.285, abs(q.y)));
    float bars = max(1.0 - smoothstep(0.004, 0.009, abs(abs(q.x) - 0.055)),
      1.0 - smoothstep(0.004, 0.009, abs(fract(q.y / 0.095 + 0.5) - 0.5) * 0.095));
    // (what is out of it: cloud and blue above, trees and grass below, far from one flat white)
    float sky = smoothstep(-0.1, -0.03, q.y + 0.022 * sin(q.x * 47.0) + 0.012 * sin(q.x * 113.0 + 1.0));
    vec3 cloud = mix(vec3(1.35, 1.27, 1.12), vec3(0.34, 0.55, 1.05), smoothstep(0.34, 0.72, 0.5 + 0.5 * sin(q.x * 37.0 + q.y * 22.0) * sin(q.y * 51.0 - q.x * 13.0 + 1.0) + q.y));
    vec3 land = vec3(0.13, 0.19, 0.09) * (0.5 + 1.1 * (0.5 + 0.5 * sin(q.x * 61.0) * sin(q.y * 79.0 + 2.0)));
    c += uBack * pane * (1.0 - 0.85 * bars) * mix(land, cloud, sky);
  }
  for (int i = 0; i < uSpots; i++) {                  // (those lit now, first)
    float c0 = uSpot[i].w;
    c += uSpotCol[i] * smoothstep(c0, c0 + (1.0 - c0) * 0.6, dot(d, uSpot[i].xyz));
  }
  return c;
}
// what comes back to the eye along v (its own frame) from the face at p (spike cell), its normal n
// as it takes the light there, gn as it lies
vec3 trace(vec3 p, vec3 v, vec3 n, vec3 gn, int cell) {
  float ci = clamp(-dot(v, n), 0.0, 1.0);
  vec3 col = fresnel(ci, 1.0 / NMID) * envLight(uRot * reflect(v, n));
  vec3 d = refract(v, n, 1.0 / NMID);
  if (dot(d, gn) > -0.02) { n = gn; d = refract(v, gn, 1.0 / NMID); }
  if (dot(d, d) < 0.5) return col;
  vec3 e[6]; float thr[6];                             // (each colour's way in, and what of it goes on)
  for (int w = 0; w < 6; w++) { e[w] = refract(v, n, 1.0 / IOR[w]); thr[w] = 1.0 - fresnel(ci, 1.0 / IOR[w]); }
  mat3 M = mat3(1.0);                                  // (its mirrorings inside, together)
  p -= gn * 2e-4;
  for (int b = 0; b < 11; b++) {
    vec3 m = march(p, d, cell);
    if (dot(d, m) > 0.86) {                            // (square enough that some colour gets out)
      for (int w = 0; w < 6; w++) {
        vec3 dw = M * e[w];
        float cw = dot(dw, m), eta = IOR[w], s2 = eta * eta * (1.0 - cw * cw);
        if (cw > 0.0 && s2 < 1.0) {
          vec3 out_ = eta * (dw - cw * m) + sqrt(1.0 - s2) * m;
          float F = fresnel(cw, eta);
          col += TINT[w] * (thr[w] * (1.0 - F)) * envLight(uRot * out_);
          thr[w] *= F;
        }
      }
    }
    d = reflect(d, m);
    M = mat3(reflect(M[0], m), reflect(M[1], m), reflect(M[2], m));
    if (max(max(thr[0], thr[2]), max(thr[3], thr[5])) < 0.015) break;
  }
  vec3 rest = envLight(uRot * d) * 0.75;               // (what is still in it, taken to come out as it goes)
  for (int w = 0; w < 6; w++) col += TINT[w] * thr[w] * rest;
  return col;
}
// the edges, a hair rounded over: mirroring the room as the rounding turns; the share of the pixel
// it takes worked out, so that it never breaks up into dots
vec3 edges(vec3 col, vec3 v) {
  vec3 dist = max(vBary, 0.0) * vAlt, px = fwidth(vBary) * vAlt + 1e-6;
  vec3 cover = clamp((min(dist + 0.5 * px, vec3(0.011)) - max(dist - 0.5 * px, vec3(0.0))) / px, 0.0, 1.0);
  for (int i = 0; i < 3; i++) {
    float k = i == 0 ? cover.x : i == 1 ? cover.y : cover.z;
    if (k < 0.002) continue;
    vec3 n = normalize(vGN + (i == 0 ? vN0 : i == 1 ? vN1 : vN2));
    float ci = -dot(v, n);
    if (ci <= 0.0) continue;
    float over = smoothstep(0.8, 0.98, -(uRot * v).z);
    vec3 c = col * (1.0 - fresnel(ci, 1.0 / NMID)) + fresnel(ci, 1.0 / NMID) * 1.5 * envLight(uRot * reflect(v, n))
      + over * 0.065 * uExpo * uTint;                  // (a polished arris catches what light there is)
    col = mix(col, c, k);
  }
  return col;
}
const vec2 OFF[4] = vec2[4](vec2(-0.125, -0.375), vec2(0.375, -0.125), vec2(0.125, 0.375), vec2(-0.375, 0.125));
void main() {
  vec3 lx = dFdx(vL), ly = dFdy(vL), wx = dFdx(vW), wy = dFdy(vW);
  int n = uHdr > 0.5 ? 1 : uSights, cell = int(vSpike + 0.5);
  vec3 sum = vec3(0.0);
  for (int s = 0; s < n; s++) {                        // (several sights a pixel: its facets are fine)
    vec2 o = n == 1 ? vec2(0.0) : n == 4 ? OFF[s] : n == 2 ? OFF[s * 2] : fract(vec2(0.7548776662, 0.5698402909) * float(s) + 0.5) - 0.5;
    vec3 p = vL + lx * o.x + ly * o.y, w = vW + wx * o.x + wy * o.y;
    vec3 v = -normalize(mix(normalize(camPos - w), vec3(0.0, 0.0, 1.0), camOrtho)) * uRot;
    sum += trace(p, v, vGN, vGN, cell);
  }
  vec3 eye = -normalize(mix(normalize(camPos - vW), vec3(0.0, 0.0, 1.0), camOrtho));
  sum /= float(n);
  sum = edges(sum, eye * uRot);
  if (uHdr > 0.5) { vec3 b = max(sum - uCut, 0.0); gl_FragColor = vec4(b / (1.0 + b / 10.0), 1.0); return; }
  vec3 k = vec3(0.72);                                 // (the brightest rolled off, its colours kept)
  vec3 t = mix(sum, k + (1.0 - k) * (1.0 - exp(-(sum - k) / (1.0 - k))), step(k, sum));
  gl_FragColor = vec4(pow(t, vec3(1.0 / 2.2)), 1.0);
}`;

// ------------------------------------------------------------------ what it sends on to the desk
// each photon: from the light, through a point of a disc across the star, into it, and (its kind)
// out at the first, second or third face where it can, to where it falls on the foot or the desk;
// or (kind 3) the straight way on, for its shadow
const vsPhoton = (g) => `
attribute float aWave, aKind;
uniform vec3 uL; uniform float uPoint, uSoft;          // the light: where (a bulb) or which way (the window's)
uniform mat3 uRot; uniform vec3 uCtr; uniform float uR;  // its frame, middle (mm) and size
uniform vec4 uReg;                                     // the picture's middle (mm) and half width, the foot's top radius
uniform float uTop, uE, uSize;
varying vec4 vC;
${starGLSL(g)}
// the first of the star a line from outside meets: into which spike, how far, the face's normal
vec3 enter(vec3 o, vec3 d, out float t, out int cell) {
  t = 1e5; cell = -1;
  vec3 nor = vec3(0.0);
  for (int k = 0; k < NF; k++) {
    float t0 = 0.0, t1 = 1e5; int face = -1; bool ok = true;
    float nd = -dot(CORE[k], d), room = dot(CORE[k], o) - RC;    // (its base: n . x <= -RC, n = -CORE)
    if (abs(nd) < 1e-7) ok = room >= 0.0;
    else if (nd < 0.0) t0 = max(t0, room / nd);
    else t1 = min(t1, room / nd);
    for (int j = 0; j < NS; j++) {
      vec3 m = SIDE[k * NS + j];
      float md = dot(m, d), gap = RS - dot(m, o);
      if (abs(md) < 1e-7) { if (gap < 0.0) ok = false; }
      else if (md < 0.0) { float s = gap / md; if (s > t0) { t0 = s; face = j; } }
      else t1 = min(t1, gap / md);
    }
    if (ok && face >= 0 && t0 < t1 && t0 < t) { t = t0; cell = k; nor = SIDE[k * NS + face]; }
  }
  return nor;
}
float h1(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; vC = vec4(0.0);
  int w = int(aWave + 0.5), kind = int(aKind + 0.5);
  vec3 axis = normalize(uL);
  if (uPoint < 0.5) {                                  // (a window: not all of it from one way)
    float q = dot(position.xy, vec2(127.1, 311.7)) + aWave * 17.0;
    axis = normalize(axis + uSoft * (vec3(h1(q), h1(q + 1.7), h1(q + 3.1)) - 0.5));
  }
  vec3 a = normalize(cross(axis, abs(axis.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0))), b = cross(axis, a);
  vec3 aim = a * position.x + b * position.y;
  vec3 o = uPoint > 0.5 ? uL : aim + axis * 4.0, d = normalize(aim - o);
  float t; int cell;
  vec3 n = enter(o, d, t, cell);
  if (cell < 0) return;
  vec3 p = o + d * t;
  float E = 1.0;
  if (kind < 3) {
    float ior = IOR[w], ci = clamp(-dot(d, n), 0.0, 1.0);
    E = 1.0 - fresnel(ci, 1.0 / ior);
    d = refract(d, n, 1.0 / ior);
    p -= n * 2e-4;
    int got = 0; bool out_ = false;
    for (int i = 0; i < 12; i++) {
      vec3 m = march(p, d, cell);
      float c = dot(d, m);
      if (ior * ior * (1.0 - c * c) < 1.0) {
        float F = fresnel(c, ior);
        if (got == kind) { d = refract(d, -m, ior); E *= 1.0 - F; out_ = true; break; }
        got++; E *= F;
      }
      d = reflect(d, m);
    }
    if (!out_) return;
  }
  vec3 P = uCtr + uR * (uRot * p), D = uRot * d;
  if (D.z > -0.03) return;
  float s = (uTop - P.z) / D.z;
  vec2 hit = P.xy + D.xy * s;
  float floor_ = uTop;
  if (s < 0.0 || length(hit - uReg.xy) > uReg.w) {
    s = -P.z / D.z; hit = P.xy + D.xy * s; floor_ = 0.0;
    if (length(hit - uReg.xy) < uReg.w) return;        // (into the side of its foot)
  }
  vec3 L = uRot * axis;
  float spread = 1.0;
  if (uPoint > 0.5) {
    vec3 bulb = uCtr + uR * (uRot * uL), to = bulb - vec3(hit, floor_), at = bulb - uCtr;
    L = normalize(to); spread = dot(to, to) / dot(at, at);
  }
  E *= uE * min(spread, 4.0) / max(L.z, 0.2);
  gl_Position = vec4((hit - uReg.xy) / uReg.z, 0.0, 1.0);
  gl_PointSize = uSize;
  vC = kind < 3 ? vec4(TINT[w] * E, 0.0) : vec4(0.0, 0.0, 0.0, E / 6.0);
}`;
const FS_PHOTON = `
uniform float uSize;
varying vec4 vC;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float k = max(0.0, 1.0 - 4.0 * dot(q, q)) * 8.0 / (3.14159 * uSize * uSize);
  gl_FragColor = vC * k;
}`;
// No light is a point (the lamp's bulb has its size, the window far more): what the stone throws is
// the softer and the fainter the further from it. Made so from the traced picture, once after each
// tracing. (uR0, uSpread: the blur's mm under the stone, and more for each mm out; uReach: mm out at
// which half is left)
const FS_SOFTEN = `
uniform sampler2D tC; uniform float uHalf, uSize, uR0, uSpread, uReach;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0 * uHalf, r = (uR0 + uSpread * d) / (2.0 * uHalf);
  float lod = max(0.0, log2(r * uSize / 2.0));
  vec4 sum = vec4(0.0); float of = 0.0;
  for (int i = 0; i < 16; i++) {
    float q = sqrt((float(i) + 0.5) / 16.0), a = float(i) * 2.39996, k = 1.0 - 0.6 * q * q;
    sum += k * textureLod(tC, vUv + q * r * vec2(cos(a), sin(a)), lod); of += k;
  }
  sum /= of;
  float far = d / uReach;
  gl_FragColor = vec4(sum.rgb / (1.0 + far * far * far * far), sum.a);
}`;
// the caustics laid on the desk and the foot's top: their shadow, then their light on what is there.
// On the pages as a share of what the paper already gives back, so that the ink stays ink: what is
// brighter ('gain': by 1 + g) and what the colour of it leaves behind ('cut': by 1 - c), the two
// nowhere both
const DECAL_VS = 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const decalFS = (what) => `
uniform sampler2D tC; uniform vec4 uReg; uniform vec3 uOrg, uCol; uniform float uShare, uGain, uMm, uTexel, uOver, uStudy;
varying vec3 vW;
const vec3 LUMA = vec3(0.299, 0.587, 0.114);
// (the pure colours of the spectrum taken a little softer, as they are seen over the room's light;
// held under 'top' by the brightest of the three, so that no colour turns into another)
vec3 tamed(vec3 l, float top) {
  l = mix(vec3(dot(l, LUMA)), l, 0.8);
  return l / (1.0 + max(l.r, max(l.g, l.b)) / top);
}
void main() {
  vec2 mm = (vW.xy - uOrg.xy) / uMm, uv = (mm - uReg.xy) / (2.0 * uReg.z) + 0.5;
  vec4 c = 0.25 * (texture2D(tC, uv + vec2(uTexel, 0.4 * uTexel)) + texture2D(tC, uv - vec2(uTexel, 0.4 * uTexel))
    + texture2D(tC, uv + vec2(-0.4 * uTexel, uTexel)) + texture2D(tC, uv - vec2(-0.4 * uTexel, uTexel)));
  float edge = 1.0 - smoothstep(0.8, 1.0, length(uv - 0.5) * 2.0);
  float shade = uShare * clamp(c.a, 0.0, 1.0) * edge;
  vec3 thrown = 1.8 * uGain * c.rgb * uCol;             // (the light it gathers and throws about)
  ${what === 'shade' ? 'gl_FragColor = vec4(0.0, 0.0, 0.0, shade);'
    : what === 'light' ? 'gl_FragColor = vec4(min(tamed(thrown, 0.8) * edge / max(1.0 - shade, 0.35), vec3(1.0)), 1.0);'
    : what === 'spark' ? 'gl_FragColor = vec4(max(tamed(thrown, 0.8) * edge - 0.12, 0.0) * 0.09, 1.0);'
    : `vec3 l = tamed(max(thrown - 0.03, 0.0), 0.55) * edge, f = l - 0.65 * dot(l, LUMA);
  // (from the study the book is small and lies slantwise under the room's dimmer light, and the same
  // share of it showed as next to nothing: seen so, the colours are given more by uStudy, 0 over the
  // book, where the reader's own sheets show them)
  f *= 1.0 + 1.4 * uStudy;
  ${what === 'gain' ? 'vec3 g = max(f, 0.0); gl_FragColor = vec4(uOver > 0.5 ? g / (1.0 + g) : g, 1.0);'
    : 'vec3 k = min(max(-f, 0.0), vec3(0.92)); gl_FragColor = vec4(uOver > 0.5 ? 1.0 - k : k, 1.0);'}`}
}`;

// ------------------------------------------------------------------ the eye's spreading of its flashes
const QUAD_VS = 'uniform vec4 uRect; varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(mix(uRect.xy, uRect.zw, vUv), 0.0, 1.0); }';
const FS_STREAK = `
uniform sampler2D tB; uniform float texel;
varying vec2 vUv;
void main() {
  vec3 s = vec3(0.0);
  for (int a = 0; a < 3; a++) {
    float ang = 0.26 + float(a) * 1.0472;
    vec2 d = vec2(cos(ang), sin(ang)) * texel;
    for (int k = 1; k <= 14; k++) {
      float r = float(k) * 2.67, w = exp(-float(k) / 3.2) * 1.57;
      s += w * (textureLod(tB, vUv + d * r, 1.1).rgb + textureLod(tB, vUv - d * r, 1.1).rgb);
    }
  }
  vec3 bloom = textureLod(tB, vUv, 2.0).rgb * 0.09 + textureLod(tB, vUv, 3.5).rgb * 0.08;
  vec2 q = abs(vUv - 0.5) * 2.0;
  gl_FragColor = vec4((s * 0.055 + bloom) * (1.0 - smoothstep(0.75, 1.0, max(q.x, q.y))), 1.0);
}`;
const FS_GLARE = `
uniform sampler2D tG; uniform float k;
varying vec2 vUv;
void main() { gl_FragColor = vec4((1.0 - exp(-texture2D(tG, vUv).rgb * 0.6)) * k, 0.0); }`;

// ------------------------------------------------------------------ the crystals in the study
// the desk's turned stand, as [radius, height] (58 round and 46 high): a baluster under its top, so
// that the great one's lower spikes (level, resting on five) stand clear above the desk's far edge.
// (Stout in the waist and widest at the foot: seen from above, on a slender stem, the top hid it and
// stood in the air over a second plate)
const STAND = [[0, 0], [55, 0], [58, 1.5], [58, 5.5], [55, 7.4], [49, 8.2], [46, 10], [40, 12.5], [34, 17], [31.5, 22],
  [32.5, 26], [36, 29], [36, 31], [33, 33], [34, 35], [40, 37.2], [48, 38.8], [52, 40], [53.5, 41.6],
  [53.5, 44], [52, 45.4], [50.5, 46], [0, 46]];
// kit: { mat (the desk's polished things), T, canvas, grain, gold, once, own, LU, S, tableZ, Wv, Hv }
export function makeCrystals(kit) {
  const { mat, T, canvas, grain, gold, once, own, LU, S, tableZ, Wv, Hv } = kit;
  const mm = (X, Y, Z) => new THREE.Vector3(Wv / 2 + X * S, -Hv / 2 + Y * S, tableZ + Z * S);
  const unmm = (w) => [(w.x - Wv / 2) / S, (w.y + Hv / 2) / S, (w.z - tableZ) / S];
  const grp = new THREE.Group(), made = [];
  const keep = (x) => { made.push(x); return x; };
  const mesh = (geo, m, X, Y, Z, order = 0, into = grp) => {
    const o = new THREE.Mesh(keep(geo), m);
    o.position.copy(mm(X, Y, Z)); o.scale.setScalar(S); o.renderOrder = order; o.frustumCulled = false;
    o.updateMatrix(); o.matrixAutoUpdate = false;
    into.add(o); return o;
  };

  // where they stand: both on the desk's mat, where the reader's window has room for them beside the
  // book or else at its far left (deskplan.js: moveTo). Paperweights' size: the great one a hand
  // across, the small one less
  const spots = [
    { kind: 'great', R: 50, X: -338, Y: 150, Z: 0, foot: { r: 37, h: 29, stem: true }, yaw: 1.03 },
    { kind: 'small', R: 36, X: -342, Y: -70, Z: 0, foot: { r: 25, h: 20, stem: true }, yaw: 1.16 },
  ];

  // their feet: ebonised, turned, a brass bead round the top
  // (turned ebony, French polished: the faint rings of its figure running round it, hardly any grain)
  const ebony = once('ebony', () => {
    const [c, x] = canvas(64, 256, 1); x.fillStyle = 'rgb(23,17,14)'; x.fillRect(0, 0, 64, 256);
    for (let i = 0, y = 0; y < 256; i++, y += 2 + (i * 7) % 9) { x.fillStyle = `rgba(${i % 3 ? '70,46,32' : '8,5,4'},${.08 + .05 * ((i * 13) % 5) / 4})`; x.fillRect(0, y, 64, 1 + (i * 5) % 3); }
    grain(x, 64, 256, 2);
    return T(c, { repeat: true });
  });
  const brassTex = once('crystalBrass', () => { const [c, x] = canvas(128, 32, 2); x.fillStyle = gold(x, 0, 0, 128, 32); x.fillRect(0, 0, 128, 32); grain(x, 128, 32, 10); return T(c, { repeat: true }); });
  const black = mat(ebony, { k: .5, lo: .35, gloss: 1, rough: .15, f0: .048, solid: true });
  const brass = mat(brassTex, { k: .45, lo: .45, gloss: 1, rough: .24, metal: 1, solid: true });
  const contact = own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vUv; void main() { float r = length(vUv - 0.5) * 2.0; float a = 0.62 * (1.0 - smoothstep(0.5, 0.72, r)) + 0.2 * (1.0 - smoothstep(0.55, 1.0, r)); if (a < 0.004) discard; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }' }));
  const lathe = (prof) => new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 56).rotateX(Math.PI / 2);
  // (a stand on the desk is made in its own mm, to be laid there and cast its shadow as the other
  // things on the desk do: shelf.js)
  const stands = [];
  function stand(at) {
    const { r, h } = at.foot, g = new THREE.Group();
    const put = (geo, m, z) => { const o = new THREE.Mesh(keep(geo), m); o.position.z = z; o.frustumCulled = false; g.add(o); };
    put(lathe(STAND.map(([a, b]) => [a * r / 58, b * h / 46])), black, 0);
    put(new THREE.TorusGeometry(50.5 * r / 58 - 1, 1.2, 10, 96), brass, h + .1);
    put(new THREE.TorusGeometry(36 * r / 58 + .3, 1.1, 10, 80), brass, 30 * h / 46);
    stands.push({ g, X: at.X, Y: at.Y, at });
  }

  const maskMat = own(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const crystals = spots.map((at) => {
    const g = star(at.kind), { r, h } = at.foot;
    // (what is made where it first stands, moved as one when it is put elsewhere)
    const parts = new THREE.Group(), home = [at.X, at.Y];
    grp.add(parts);
    if (at.foot.stem) stand(at);
    else {
      mesh(lathe([[0, 0], [r, 0], [r + 2, h * .1], [r + 2, h * .26], [r - 2, h * .34], [r - 3.5, h * .62], [r, h * .75], [r + .5, h * .88], [r - 1.5, h], [0, h]]), black, at.X, at.Y, at.Z, 0, parts);
      mesh(new THREE.TorusGeometry(r - 2.4, Math.min(1.5, h * .12), 10, 96), brass, at.X, at.Y, at.Z + h + .1, 0, parts);
      mesh(new THREE.PlaneGeometry((r + 18) * 2, (r + 18) * 2), contact, at.X + 5, at.Y + 6, at.Z + .25, -5, parts);
    }
    const mid = [at.X, at.Y, at.Z + h + RESTS * at.R];
    const rest = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...restOf(at.kind)), new THREE.Vector3(0, 0, -1));
    const cube = keep(new THREE.WebGLCubeRenderTarget(256, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
    const cam = new THREE.CubeCamera(3 * S, 30000 * S, cube);
    cam.position.copy(mm(...mid));
    const uniforms = {
      camPos: LU.camPos, camOrtho: LU.camOrtho, uRot: { value: new THREE.Matrix3() }, uEnv: { value: cube.texture },
      uCtr: { value: new THREE.Vector3(...mid) }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uBack: { value: new THREE.Vector3() },
      uWin: { value: new THREE.Vector4(ROOM.win.x0, ROOM.win.x1, ROOM.win.z0, ROOM.win.z1) }, uWinY: { value: ROOM.wall + ROOM.deep }, uWinK: { value: 1 },
      uSpot: { value: Array.from({ length: NSPOT }, () => new THREE.Vector4(0, 0, 1, 2)) }, uSpotCol: { value: Array.from({ length: NSPOT }, () => new THREE.Vector3()) }, uSpots: { value: 0 },
      // (half as many on a dense screen, whose pixels already look twice as finely each way: while the
      // view moves; as it lies still, all of them: sights(true))
      uHdr: { value: 0 }, uCut: { value: 3 }, uExpo: { value: 1.2 }, uSights: { value: Math.ceil((at.sights || 4) / (devicePixelRatio >= 1.5 ? 2 : 1)) },
    };
    const m = own(new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: fsCrystal(g) }));
    const geo = keep(geometry(g));
    const body = new THREE.Mesh(geo, m);
    body.frustumCulled = false; body.matrixAutoUpdate = false;
    grp.add(body);
    // (the same, drawn alone for its glare)
    const flash = new THREE.Mesh(geo, m);
    flash.frustumCulled = false; flash.matrixAutoUpdate = false;
    // (and its outline alone, for where the room's shade is not laid: post.js, o.glass)
    const mask = new THREE.Mesh(geo, maskMat);
    mask.frustumCulled = false; mask.matrixAutoUpdate = false;
    const c = { at, g, mid, rest, body, flash, mask, uniforms, cube, back: null, cam, env: '', taking: '', face: 0, yaw: at.yaw, spin: 0, parts, home, stand: null };
    pose(c);
    return c;
  });
  function pose(c) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), c.yaw).multiply(c.rest);
    const M = new THREE.Matrix4().compose(mm(...c.mid), q, new THREE.Vector3().setScalar(c.at.R * S));
    for (const o of [c.body, c.flash, c.mask]) { o.matrix.copy(M); o.matrixWorld.copy(M); o.matrixWorldNeedsUpdate = true; }
    c.uniforms.uRot.value.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
  }

  // ---------------------------------------------------------------- their caustics
  // (as far as their long coloured rays reach: over the book, from beside it. The small one's own,
  // over less of the desk and as finely: it sends on as much less light as it is smaller)
  const photons = (n) => {                              // n across the disc, six colours, four kinds
    const grid = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = (i + .5 + .35 * Math.sin(i * 12.9 + j * 4.1)) / n * 2 - 1, y = (j + .5 + .35 * Math.sin(i * 3.7 + j * 9.3)) / n * 2 - 1;
      if (x * x + y * y < 1) grid.push(x, y);
    }
    const N = grid.length / 2, pos = new Float32Array(N * 24 * 3), wave = new Float32Array(N * 24), kind = new Float32Array(N * 24);
    let k = 0;
    for (let w = 0; w < 6; w++) for (let e = 0; e < 4; e++) for (let i = 0; i < N; i++, k++) { pos[k * 3] = grid[i * 2]; pos[k * 3 + 1] = grid[i * 2 + 1]; wave[k] = w; kind[k] = e; }
    const geo = keep(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aWave', new THREE.BufferAttribute(wave, 1)); geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    return { geo, N };
  };
  const fine = photons(200), rough = photons(80);
  const baker = new THREE.Camera();
  // the part of it that falls on the open book: its own sheets laid at the height of the pages (in the
  // study, part of the scene; the reader has them drawn alone and laid over its pages, book.js).
  // Of the scene under them: gain adds g times it, cut takes c times it away
  const pageLight = new THREE.Group(), pageGeo = keep(new THREE.PlaneGeometry(1, 1));
  const onPages = [];
  const PAGE_BLEND = { cut: [THREE.ZeroFactor, THREE.OneMinusSrcColorFactor], gain: [THREE.DstColorFactor, THREE.OneFactor] };
  // (drawn alone, the first stone's of a kind is written as it is and the next laid on it: what the
  // paper is multiplied by, multiplied; what it is dodged by, screened: dodged by one, then the other)
  const ALONE = { cut: [THREE.DstColorFactor, THREE.ZeroFactor], gain: [THREE.OneFactor, THREE.OneMinusSrcColorFactor] };
  // one stone's: traced into a picture of the desk about it (half: mm each way, size: texels),
  // softened, and laid on the desk, its foot's top and the pages
  // (more: sitting low on its flat foot, the small one drops much of its light under itself, out of
  // sight from above: what shows is given a little more)
  function raysOf(c, n, half, size, more = 1) {
    const GAIN = more * ((2 * half / size) / (380 / 384)) ** -2;
    const reg = new THREE.Vector4(c.at.X, c.at.Y, half, c.at.foot.r - 1.5);
    const caustic = keep(new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
    const soft = keep(new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false }));
    const pm = own(new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uL: { value: new THREE.Vector3() }, uPoint: { value: 0 }, uSoft: { value: .09 }, uRot: c.uniforms.uRot, uCtr: c.uniforms.uCtr,
        uR: { value: c.at.R }, uReg: { value: reg }, uTop: { value: c.at.foot.h + .2 }, uE: { value: 1 }, uSize: { value: 3.2 } },
      vertexShader: vsPhoton(c.g), fragmentShader: FS_PHOTON }));
    const dots = new THREE.Points(fine.geo, pm);
    dots.frustumCulled = false;
    const decalU = { tC: { value: soft.texture }, uReg: { value: reg }, uOrg: { value: mm(0, 0, 0) }, uCol: { value: new THREE.Vector3(1, 1, 1) }, uShare: { value: 0 }, uGain: { value: 0 }, uMm: { value: S }, uTexel: { value: .9 / size }, uOver: { value: 0 }, uStudy: { value: 0 } };
    Object.entries(PAGE_BLEND).forEach(([what, [src, dst]], i) => {
      const m = own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: decalU, vertexShader: DECAL_VS, fragmentShader: decalFS(what),
        blending: THREE.CustomBlending, blendSrc: src, blendDst: dst, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
      const o = new THREE.Mesh(pageGeo, m);
      o.frustumCulled = false; o.renderOrder = 40 + i * .1 + n * .01; o.name = what;
      pageLight.add(o);
      onPages.push({ o, first: n === 0, inScene: [src, dst], order: o.renderOrder });
    });
    const decals = ['shade', 'light', 'spark'].map((what, i) => {
      const m = own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: decalU, vertexShader: DECAL_VS, fragmentShader: decalFS(what),
        ...(what === 'shade' ? {} : { blending: THREE.CustomBlending, blendSrc: what === 'light' ? THREE.DstColorFactor : THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }) }));
      const desk = mesh(new THREE.PlaneGeometry(half * 2, half * 2), m, c.at.X, c.at.Y, .45, -4.9 + i * .01, c.parts);
      const top = mesh(new THREE.CircleGeometry(c.at.foot.r - 3.6, 56), m, c.at.X, c.at.Y, c.at.foot.h + .35, 1 + i * .01, c.parts);
      return [desk, top];
    }).flat();
    return { c, half, size, GAIN, reg, caustic, soft, pm, dots, decalU, decals, key: '', rough: false };
  }
  const rays = [raysOf(crystals[0], 0, 330, 768), raysOf(crystals[1], 1, 220, 512, 1.5)];
  pageLight.visible = false;
  grp.add(pageLight);
  let lightOn = false, openBook = null;
  // w: a page's width, h: its height (mm), z: the world height they lie at; null: no open book there.
  // (deck: one slide's sheet, not two pages; drawn after the vignette, as those sheets are, book.js sheetMesh)
  function pages(book) {
    openBook = book;
    if (book) {
      const o = mm(0, 0, 0);
      pageLight.position.set(o.x, o.y, book.z);
      pageLight.scale.set((book.deck ? 1 : 2) * book.w * S, book.h * S, 1);
      for (const { o: q, order } of onPages) q.renderOrder = order + (book.deck ? 1000 : 0);
    }
    pageLight.visible = !!openBook && lightOn;
  }
  // (one of the two kinds drawn alone as the sheet laid over the reader's pages takes it: 'gain' what
  // it is dodged by, 'cut' what it is multiplied by; opaque, nothing under it. false: back in the scene)
  function alone(what) {
    for (const r of rays) r.decalU.uOver.value = what ? 1 : 0;
    for (const { o, first, inScene } of onPages) {
      o.visible = !what || o.name === what;
      const m = o.material;
      m.blending = what && first ? THREE.NoBlending : THREE.CustomBlending;
      [m.blendSrc, m.blendDst] = what ? ALONE[o.name] : inScene;
    }
  }
  // (none of the stars' light on the pages, nor their flashes: while the room's light on the reader's
  // pages is taken from the scene's picture — theirs is laid over the pages by its own sheets, as it
  // changes; taken with the room's it lay there twice, and the second stayed while the stone turned)
  let hushed = false;
  function quiet(on) { hushed = on; for (const { o } of onPages) o.material.visible = !on; }
  // the light that falls on a stone now, for what it sends on: the lamp's bulb when lit, else the
  // room's window behind the reader by day; share: how much of the desk's light about it that is
  function source(p, c) {
    const lamp = window.Lamp;
    if (lamp?.on?.()) {
      const v = lamp.worldVals(), b = [v.lampS[0], -v.lampS[1], v.lampS[2]], bulb = unmm(new THREE.Vector3(...b));
      const lit = lamp.light([mm(c.at.X, c.at.Y, 0).x, -mm(c.at.X, c.at.Y, 0).y, tableZ], [0, 0, 1], 1, v);
      const l = (lit[0] + lit[1] + lit[2]) / 3, room = v.lampK[3];
      const share = clamp((l - room) / Math.max(l, .01), .15, .85);
      return { key: 'lamp|' + lamp.rig().key, bulb, share, gain: 1.4 + share, col: v.lampTint, soft: 0 };
    }
    return { key: 'day', dir: norm([-.4, -.52, .76]), share: along(p, 0, .26, .46), gain: along(p, 0, .6, 1.1), col: along(p, [.6, .7, 1], [1, .8, .6], [1, .98, .95]), soft: .07 };
  }
  function bake(gl, r, src, quick) {
    const { c, half, size, pm, dots } = r, set = quick ? rough : fine, u = pm.uniforms, inv = new THREE.Matrix3().copy(c.uniforms.uRot.value).transpose();
    dots.geometry = set.geo;
    if (src.bulb) { u.uPoint.value = 1; u.uL.value.set(...src.bulb).sub(c.uniforms.uCtr.value).divideScalar(c.at.R).applyMatrix3(inv); }
    else { u.uPoint.value = 0; u.uL.value.set(...src.dir).applyMatrix3(inv); u.uSoft.value = src.soft; }
    u.uSize.value = quick ? 5.5 : 3.2;
    // (what each carries, against the light falling straight on the desk beside it: the disc's part
    // of it, over a texel)
    const texel = (2 * half / size) ** 2;
    u.uE.value = Math.PI * c.at.R ** 2 / set.N / texel;
    gl.setRenderTarget(r.caustic);
    gl.render(dots, baker);
    // (as big as the light is, seen from the stone: the bulb in its shade some 5 cm across at half a
    // metre; the window and the sky in it far wider)
    const s = soften.material.uniforms, far = half / 330;
    [s.uR0.value, s.uSpread.value, s.uReach.value] = src.bulb ? [1.2, .018, 280 * far] : [2, .028, 260 * far];
    s.tC.value = r.caustic.texture; s.uHalf.value = half; s.uSize.value = size;
    gl.setRenderTarget(r.soft);
    gl.render(soften, baker);
    gl.setRenderTarget(null);
  }

  // ---------------------------------------------------------------- the glare
  const bright = keep(new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
  const streaks = keep(new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, depthBuffer: false }));
  const quadGeo = keep(new THREE.PlaneGeometry(2, 2));
  const full = new THREE.Vector4(-1, -1, 1, 1), rect = new THREE.Vector4();
  const pass = (uniforms, fs, extra = {}) => { const m = own(new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VS, fragmentShader: fs, depthTest: false, depthWrite: false, ...extra })); const q = new THREE.Mesh(quadGeo, m); q.frustumCulled = false; return q; };
  const soften = pass({ uRect: { value: full }, tC: { value: null }, uHalf: { value: 330 }, uSize: { value: 768 }, uR0: { value: 1 }, uSpread: { value: .05 }, uReach: { value: 200 } }, FS_SOFTEN);
  const streak = pass({ uRect: { value: full }, tB: { value: bright.texture }, texel: { value: 1 / 256 } }, FS_STREAK);
  const glow = pass({ uRect: { value: rect }, tG: { value: streaks.texture }, k: { value: 1 } }, FS_GLARE,
    { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const _p = new THREE.Vector4(), _crop = new THREE.Matrix4(), _was = new THREE.Matrix4(), _e = new THREE.Vector3();
  // (to: the target drawn into, null the window; big: how much of the window's part that is is shown larger)
  function glare(gl, cam, k, to = null, big = 1) {
    if (k <= 0 || hushed) return;
    const vp =new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const inv = new THREE.Matrix4().copy(cam.matrixWorldInverse).invert();
    const right = new THREE.Vector3().setFromMatrixColumn(inv, 0).normalize(), up = new THREE.Vector3().setFromMatrixColumn(inv, 1).normalize();
    const proj = (w) => { _p.set(w.x, w.y, w.z, 1).applyMatrix4(vp); return _p.w > 0 ? [_p.x / _p.w, _p.y / _p.w] : null; };
    for (const c of crystals) {
      const at = mm(...c.mid), r = c.at.R * S, o = proj(at), a = proj(_e.copy(at).addScaledVector(right, r)), b = proj(_e.copy(at).addScaledVector(up, r));
      if (!o || !a || !b) continue;
      const hx = Math.abs(a[0] - o[0]) * 2.4, hy = Math.abs(b[1] - o[1]) * 2.4;
      if (o[0] + hx < -1 || o[0] - hx > 1 || o[1] + hy < -1 || o[1] - hy > 1 || hx > 3 * big) continue;
      // (across the room a crystal is a few pixels, and its flash less than one: eight pictures a frame for nothing)
      const near = clamp((hy / 2.4 * innerHeight / 2 / big - 10) / 8, 0, 1);
      if (near <= 0) continue;
      rect.set(o[0] - hx, o[1] - hy, o[0] + hx, o[1] + hy);
      // (the crystal alone, as that part of the window sees it)
      _was.copy(cam.projectionMatrix);
      _crop.set(1 / hx, 0, 0, -o[0] / hx, 0, 1 / hy, 0, -o[1] / hy, 0, 0, 1, 0, 0, 0, 0, 1);
      cam.projectionMatrix.premultiply(_crop);
      c.uniforms.uHdr.value = 1;
      gl.setRenderTarget(bright); gl.render(c.flash, cam);
      c.uniforms.uHdr.value = 0;
      cam.projectionMatrix.copy(_was);
      gl.setRenderTarget(streaks); gl.render(streak, baker);
      gl.setRenderTarget(to);
      const auto = gl.autoClear; gl.autoClear = false;
      glow.material.uniforms.k.value = k * near;
      gl.render(glow, baker);
      gl.autoClear = auto;
      gl.setRenderTarget(null);
    }
  }

  // ---------------------------------------------------------------- the hour, the room about them
  // (those lit now gathered, to be handed on: the dark ones not worked through in the shader)
  const lights = [];
  const spotAt = (dir, radius, col) => { if (Math.max(...col) > .02) lights.push([dir, radius, col]); };
  const toward = (c, p) => norm(sub(p, c.mid));
  let phaseNow = 1;
  // (p: the sky's phase, t seconds)
  function light(p, t) {
    phaseNow = p;
    const lamp = window.Lamp, lit = lamp?.on?.(), dusk = clamp((.62 - p) / .25, 0, 1);
    const flicker = (i) => dusk * (.9 + .1 * Math.sin(t * 11 + i * 3) * Math.sin(t * 4.3 + i));   // (as chamber.js's)
    const glass = ROOM.wall + ROOM.deep;
    for (const c of crystals) {
      // (the sun in the window: high by day, low and red at dusk; at night the moon)
      spotAt(toward(c, along(p, [170, glass, 1050], [-430, glass, 640], [-360, glass, 1010])), along(p, 1.1, 1.4, 1.1), along(p, [9, 12, 19], [34, 15, 4], [26, 23, 19]));
      // (bright cloud on its other side)
      spotAt(toward(c, [330, glass, 920]), .8, along(p, [0, 0, 0], [5, 3, 2.4], [17, 19, 23]));
      // (the sky light high in the room by day)
      spotAt(norm([.25, -.35, .9]), 5, along(p, [.1, .1, .16], [.7, .55, .45], [3.4, 3.3, 3.1]));
      // (the wall sconces flanking the window, §7.5)
      for (const [i, sx] of (ROOM.sconces || [-745, 745]).entries()) spotAt(toward(c, [sx, ROOM.wall - 66, 748]), .95, [34, 18, 6.5].map((v) => v * flicker(i + 3)));
      // (gas brackets on the wall behind the reader, lit in the evening)
      spotAt(norm([-.66, -.7, .28]), 1.2, [17, 10, 4].map((v) => v * Math.max(dusk, 0)));
      spotAt(norm([.72, -.64, .26]), .9, [12, 7.4, 3.2].map((v) => v * Math.max(dusk, 0)));
      // (a second window behind, by day: small and sharp)
      spotAt(norm([.46, -.82, .34]), 2.2, along(p, [0, 0, 0], [1.2, .8, .6], [7, 7.6, 9]));
      // (and the small bright things about a room: a brass knob's shine, a glazed picture, a door's
      // fanlight by day, candles elsewhere in the house after dark: each a little sun to the stones)
      for (const [dir, rad, day, night] of [[[-.93, -.18, .31], 1.3, [9, 9, 8], [9, 5, 2]], [[.88, .24, .41], 1.1, [8, 8.4, 9.5], [3, 4, 7]], [[-.24, -.55, .8], 1.6, [6, 6, 6.4], [6, 3.6, 1.6]]]) spotAt(norm(dir), rad, along(p, night, night.map((v, k) => (v + day[k] * .4) / 1.4), day));
      // (the lamp's bulb, seen into the mouth of its shade)
      if (lit) {
        const v = lamp.worldVals(), b = new THREE.Vector3(v.lampS[0], -v.lampS[1], v.lampS[2]), bm = unmm(b), to = sub(bm, c.mid), d = Math.hypot(...to);
        const w = mm(...c.mid), from = norm(sub([w.x, -w.y, w.z], v.lampS.slice(0, 3)));
        const into = smooth(0, .45, dot(from, v.lampD));
        spotAt(norm(to), Math.atan2(22, d) * 180 / Math.PI, v.lampTint.map((k) => k * 70 * (.12 + .88 * into)));
        // (and the lit mouth of the shade about it)
        spotAt(norm(to), Math.atan2(75, d) * 180 / Math.PI, v.lampTint.map((k) => k * 3.2 * (.2 + .8 * into)));
      }
      const u = c.uniforms;
      u.uSpots.value = lights.length;
      lights.splice(0).forEach(([dir, radius, col], i) => { u.uSpot.value[i].set(...dir, Math.cos(radius * Math.PI / 180)); u.uSpotCol.value[i].set(...col); });
      u.uWinK.value = along(p, .5, .7, .75);
      u.uExpo.value = along(p, lit ? 1.9 : 1.6, 1.3, 1.15);
      u.uCut.value = along(p, 1.8, 2.4, 3);            // (the eye used to the dark: flashes spread the more)
      u.uBack.value.set(...along(p, [.03, .045, .1], [.7, .45, .33], [1.85, 2.05, 2.35]));
      u.uTint.value.set(...roomLight(p)).multiplyScalar((1 + along(p, .5, .36, .2)) * (lit ? .78 : 1));
    }
  }
  // what of them must be taken again before the next frame: the room from where each stands (its
  // key: the hour, the lamp, the books on the desk), all six ways of each the first time, after that
  // one way at a time, each in turn, one a frame, drawn on a cube aside and shown when it is whole
  let after = 0;
  const keyNow = (p) => `${Math.round(p * 24)}|${window.Lamp?.on?.() ? window.Lamp.rig().key : 0}|${(window.Desk?.list() || []).map((b) => b.id).join()}`;
  // (one face a frame, though the desk's draw, the frame's own and the pacing's each ask: those that come within 12 ms of one another are one frame.
  // Taking all there was time for in a frame, 8 ms of the main thread, two or three, made the change of sky draw a third fewer frames than one a
  // frame: the desk at that size keeps the card busy to the last, and a face more is a frame longer)
  let slot = -1e3, taken = 0;
  const room = () => { const now = performance.now(); if (now - slot >= 12) { slot = now; taken = 0; } return !taken; };
  function pending(p) {
    if (!room()) return null;
    const key = keyNow(p), fresh = crystals.filter((c) => !c.env);
    if (fresh.length) return { key, list: fresh, face: -1 };
    let c = crystals.find((x) => x.face > 0);
    for (let i = 0; !c && i < crystals.length; i++) {
      const x = crystals[(after + i) % crystals.length];
      if (x.env !== key) { c = x; x.taking = key; after = crystals.indexOf(x) + 1; }
    }
    return c ? { key: c.taking, list: [c], face: c.face } : null;
  }
  // (still some to take: another frame wanted)
  const busy = () => { const key = keyNow(phaseNow); return crystals.some((c) => c.face > 0 || c.env !== key); };
  // A face of the cube sees a sixth of the room, and the room's meshes are drawn whether they are in view or not (they are not culled: the main view's
  // case and hearth views take some of them from sight): a face was 1440 draws, 10-35 ms of the frame it was taken in, a dozen of them after each move of
  // the stars. Culled here, by their bounds a little larger (the shaders sway some of them), those whose vertex shader puts the geometry where the
  // matrices say; not a flame's card (flame.js), which is set at a point of its own and has bounds of the card where it was made.
  const bounded = (o) => o.isMesh && o.frustumCulled === false && !o.isInstancedMesh && !o.isSkinnedMesh && o.geometry && o.material
    && o.onBeforeRender === THREE.Object3D.prototype.onBeforeRender
    && [].concat(o.material).every((m) => !m.isShaderMaterial || /(modelMatrix|modelViewMatrix)\s*\*\s*vec4\(\s*position/.test(m.vertexShader) && !/\bfoot\b/.test(m.vertexShader));
  function culling(scene) {
    const list = [], was = new Map();
    scene.traverse((o) => { if (bounded(o)) list.push(o); });
    for (const o of list) {
      const g = o.geometry, bs = g.boundingSphere || (g.computeBoundingSphere(), g.boundingSphere);
      if (!was.has(bs)) { was.set(bs, bs.radius); bs.radius = bs.radius * 1.25 + 30; }
      o.frustumCulled = true;
    }
    return { list, was };
  }
  // (the caller has set the room's light as the study has it; camPos: the shared uniform)
  function capture(gl, scene, todo, camPos) {
    const cull = culling(scene);
    try { captureFaces(gl, scene, todo, camPos); taken++; } finally {
      if (cull) { for (const [bs, r] of cull.was) bs.radius = r; for (const o of cull.list) o.frustumCulled = false; }
    }
  }
  function captureFaces(gl, scene, todo, camPos) {
    for (const c of todo.list) {
      camPos.copy(mm(...c.mid));
      c.body.visible = false;
      c.cam.updateMatrixWorld(true);
      if (todo.face < 0) { c.cam.update(gl, scene); c.env = todo.key; }
      else {                                           // (the picture's other faces drawn on a cube aside: the star keeps its picture of the room as it was till the new one is whole, then has it at once)
        const to = c.back ||= keep(new THREE.WebGLCubeRenderTarget(256, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })), tex = to.texture, mips = tex.generateMipmaps;
        tex.generateMipmaps = mips && todo.face === 5;   // (the picture's smaller sizes made after the last)
        gl.setRenderTarget(to, todo.face);
        gl.render(scene, c.cam.children[todo.face]);
        tex.generateMipmaps = mips;
        c.face = (todo.face + 1) % 6;
        if (!c.face) { c.env = todo.key; c.back = c.cube; c.cube = to; c.cam.renderTarget = to; c.uniforms.uEnv.value = tex; }
      }
      c.body.visible = true;
    }
    gl.setRenderTarget(null);
  }
  // the caustics brought up to what is lit now (rough while it turns: each as it turns itself)
  function caustics(gl) {
    let on = false;
    for (const r of rays) {
      const src = source(phaseNow, r.c), spinning = r.c.spin > 0;
      const key = `${src.key}|${r.c.yaw.toFixed(3)}`;
      if (key !== r.key || (r.rough && !spinning)) { bake(gl, r, src, spinning); r.key = key; r.rough = spinning; }
      r.decalU.uShare.value = src.share;
      r.decalU.uGain.value = src.gain * r.GAIN;
      r.decalU.uCol.value.set(...src.col);
      const lit = src.share > .005;
      for (const d of r.decals) d.visible = lit;
      on = on || lit;
    }
    lightOn = on;
    pageLight.visible = !!openBook && on;
  }
  // (how far the study looks at the book from off it: 0 over it, 1 risen)
  const studyLook = (k) => { for (const r of rays) r.decalU.uStudy.value = k; };
  // the facets' sights a pixel: the view still, as many as the stone is given (their edges are fine: two
  // a pixel on a dense screen left them stepped and soft); moving, half of them where the pixels are
  // dense (the frames count then, and the eye cannot make the edges out)
  const sights = (still) => { for (const c of crystals) c.uniforms.uSights.value = Math.ceil((c.at.sights || 4) / (devicePixelRatio >= 1.5 && !still ? 2 : 1)); };
  const lightKey = () => rays.map((r) => `${r.key}|${r.rough}|${r.decalU.uGain.value.toFixed(3)}|${r.decalU.uCol.value.toArray().map((v) => v.toFixed(2))}`).join(';');

  // ---------------------------------------------------------------- put elsewhere on the desk
  // (settled: left there. On the way, its picture of the room is not taken again)
  function moveTo(i, X, Y, settled = true) {
    const c = crystals[i];
    if (!c) return false;
    const moved = Math.abs(c.at.X - X) > .01 || Math.abs(c.at.Y - Y) > .01;
    if (moved) {
      c.at.X = X; c.at.Y = Y; c.mid = [X, Y, c.mid[2]];
      c.parts.position.set((X - c.home[0]) * S, (Y - c.home[1]) * S, 0); c.parts.updateMatrixWorld(true);
      c.uniforms.uCtr.value.set(...c.mid);
      c.cam.position.copy(mm(...c.mid));
      pose(c);
      const r = rays[i]; r.reg.x = X; r.reg.y = Y; r.key = '';
      c.stand?.setPos(X, Y);
      c.stale = true;
    }
    if (settled && c.stale) { c.stale = false; if (c.env) { c.env = 'moved'; c.face = 0; } }
    return moved;
  }
  const bind = (at, rec) => { const c = crystals.find((x) => x.at === at); if (c) c.stand = rec; };
  const where = () => crystals.map((c) => ({ X: c.at.X, Y: c.at.Y, R: c.at.R, Z: c.mid[2] }));
  // (the room changed about them — the cases' books made after the first pictures were taken: taken again, a face a frame)
  const retake = () => { for (const c of crystals) if (c.env) { c.env = 'moved'; c.face = 0; } };

  // ---------------------------------------------------------------- touched
  const _ray = new THREE.Ray(), _s = new THREE.Sphere(), _hit = new THREE.Vector3();
  // the one a line of sight meets (its index), else null
  function hit(origin, dir) {
    _ray.set(origin, dir);
    let best = null, bd = Infinity;
    crystals.forEach((c, i) => {
      _s.set(mm(...c.mid), c.at.R * S * .8);
      if (_ray.intersectSphere(_s, _hit) && _hit.distanceTo(origin) < bd) { bd = _hit.distanceTo(origin); best = i; }
    });
    return best;
  }
  // set turning on its foot with a flick; it runs down by itself
  function spin(i) { const c = crystals[i]; if (c) c.spin = Math.min(11, c.spin + 6.5); }
  function step(dt) {
    let busy = false;
    for (const c of crystals) {
      if (c.spin <= 0) continue;
      c.yaw += c.spin * dt;
      c.spin = Math.max(0, c.spin - (c.spin * .55 + .35) * dt);
      pose(c);
      busy = true;
    }
    return busy;
  }
  function dispose() { for (const x of made) x.dispose(); }
  light(1, 0);
  // the outlines of those in the scene and shown (for post.js)
  const glass = () => crystals.filter((c) => { let o = c.body; for (; o.parent; o = o.parent) if (!o.visible) return false; return o.isScene && o.visible; }).map((c) => c.mask);
  // (how far the rays of each go over the desk, world px: the frames there not mixed as it turns, post.js)
  const reach = () => crystals.map((c, i) => { const p = mm(...c.mid); return { x: p.x, y: p.y, z: p.z, far: [330, 220][i] * S }; });
  return { grp, stands, light, glass, reach, pending, busy, capture, caustics, glare, hit, spin, step, dispose, moveTo, bind, where, retake, spots: () => crystals.map((c) => ({ mid: c.mid, R: c.at.R })), pages, pageLight, alone, quiet, lightKey, studyLook, sights };
}
