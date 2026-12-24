// The study as an eye sees it (its shade wherever the camera is; what is out of focus only as one
// sits back from the page): where things meet, the room's light does not get in (screen-space ambient occlusion);
// what is nearer or further than what is looked at goes soft, the eye following the pointer (depth of
// field; the view through the window as far off as can be); a faint glare about the window and the
// flames. The scene is drawn into a target of its own with its depth; the passes work at half css
// pixels (what they make is soft) and are laid back over it at full size, so a Retina window keeps
// its sixty frames. While the view moves, each frame is mixed with those before, carried to where they
// now fall: a hair line of gilt, a speck of light on a moulding, the shade in a frame's rebate blink
// no more as the head moves (ISSUE-12). Still, nothing is mixed: the picture is the frame itself, with
// no grain crawling in it (ISSUE-07).
import * as THREE from './vendor/three.module.js';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// the point seen at uv, in the eye's frame
const VIEW = `
uniform sampler2D tDepth;
uniform mat4 invProj;
vec3 viewAt(vec2 uv) {
  // (the depth and the point it was taken at of the same pixel: else a wall seen aslant came out ridged)
  vec2 size = vec2(textureSize(tDepth, 0));
  ivec2 at = ivec2(clamp(uv * size, vec2(0.0), size - 1.0));
  float z = texelFetch(tDepth, at, 0).r;
  vec4 p = invProj * vec4((vec2(at) + 0.5) / size * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}`;
// how much of the room's light gets to each point (r), how near it is, in dioptres (g; 0 out of the
// window, as far as can be), and how much of the window is hidden from it (b: the shadows daylight
// casts toward the reader)
// the view itself, not the balcony before it: the box it is drawn on (chamber.js), mm
const AWAY = `bool away(vec3 r, float outY) { return r.y > outY + 1440.0 || (r.y > outY + 20.0 && (abs(r.x) > 2600.0 || r.z > 2600.0 || r.z < -2600.0)); }`;
const AO_FS = `
${VIEW}
uniform sampler2D tGlass;                          // (the crystals: they neither take shade nor cast it here)
uniform mat4 invView, view, proj;
uniform vec4 roomOrg, winBox;
uniform float outY, eyeZ, unit, radius, p00, p11, pw3, pw4, strength, winY, sun;
uniform vec2 texel;
varying vec2 vUv;
const int N = 12, STEPS = 10;
uniform vec3 pg0o, pg0a, pg0b, pg1o, pg1a, pg1b;   // (the open book's two sides: window px, y down)
// The open book's pages take no shadow from the window: seen only as far as the window shows what
// casts it, a thick book put down beyond the open one laid a stepped dark band across the heads of
// its pages, and a different one in each of the book risen, the desk's picture and the light taken
// from that for the reader's pages
float onPage(vec2 p, vec3 o, vec3 a, vec3 b) {
  float aa = dot(a.xy, a.xy), bb = dot(b.xy, b.xy);
  if (aa < 1.0 || bb < 1.0) return 0.0;
  vec2 d = p - o.xy, e = 14.0 / sqrt(vec2(aa, bb));
  float u = dot(d, a.xy) / aa, v = dot(d, b.xy) / bb;
  return smoothstep(-e.x, 0.0, u) * smoothstep(-e.x, 0.0, 1.0 - u) * smoothstep(-e.y, 0.0, v) * smoothstep(-e.y, 0.0, 1.0 - v);
}
// toward one of sixteen points about the middle of the window (by the pixel's place in a 4 x 4
// pattern, which the blurs bring together: a soft edge, softer the further what casts it): is anything
// in the way? (over the whole window, sixteen points left a fan of sixteen faint copies of a thin thing)
float windowShadow(vec3 P, vec3 n, vec3 r, vec2 c4) {
  // (the window's own wall, round the opening, sees nothing of it: its mouldings and the frames hung
  // on it cast no shadow from daylight)
  if (r.y > winY - 70.0 && (r.x < winBox.x - 5.0 || r.x > winBox.y + 5.0 || r.z < winBox.z - 5.0 || r.z > winBox.w + 5.0
    || length(vec2(r.x - 0.5 * (winBox.x + winBox.y), max(0.0, r.z - winBox.w + 0.5 * (winBox.y - winBox.x)))) > 0.5 * (winBox.y - winBox.x) + 5.0)) return 0.0;
  vec2 at = vec2(0.5, 0.55) + ((c4 + 0.5) * 0.25 - 0.5) * 0.36;
  vec3 to = vec3(mix(winBox.x, winBox.y, at.x), winY, mix(winBox.z, winBox.w, at.y));
  vec3 d = to - r;
  // (deep in the room the window is small and most of the light has come off the walls: at three metres the clock and the
  // chandelier's cup laid soot on the plaster, as dark as a shadow on the desk)
  float far = min(1.0, 2.9e6 / dot(d, d));
  d = normalize(d);
  float facing = dot(normalize(mat3(invView) * n), d);
  if (facing < 0.04) return 0.0;
  vec3 mm = mat3(view) * d * unit;                       // a millimetre toward it, in the eye's frame
  vec3 from = P + n * unit * 2.5;
  float j = mod(c4.x * 3.0 + c4.y, 4.0) * 0.25;
  for (int i = 0; i < STEPS; i++) {
    float f = (float(i) + 0.3 + j * 0.7) / float(STEPS);
    vec3 Q = from + mm * (3.0 + 300.0 * f * f);
    vec4 c = proj * vec4(Q, 1.0);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float before = (viewAt(uv).z - Q.z) / unit;          // mm what is seen there stands before the ray
    // (the window is broad: the further off what is in the way, the fainter its shadow, so that
    // the far side of the bookcase's shadow on the wall fades out instead of ending in a line)
    if (before > 3.0 && before < 120.0 && texture2D(tGlass, uv).r < 0.5) return far * min(1.0, facing * 4.0) * (1.0 - 0.9 * f * f);
  }
  return 0.0;
}
${AWAY}
void main() {
  vec3 P = viewAt(vUv);
  float d = (eyeZ - P.z) / unit;
  float iD = 1000.0 / max(d, 60.0);
  vec3 W = (invView * vec4(P, 1.0)).xyz;
  vec3 r = (W - roomOrg.xyz) * roomOrg.w;
  // (the view; and the balcony before it, near enough to go by its own place as the eye moves)
  if (away(r, outY)) { gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); return; }
  if (r.y > outY - 9.0) { gl_FragColor = vec4(1.0, iD, 0.0, r.y > outY + 50.0 ? 0.0 : 1.0); return; }   // (alpha 0: the balcony and its iron)
  if (texture2D(tGlass, vUv).r > 0.5) { gl_FragColor = vec4(1.0, iD, 0.0, 1.0); return; }
  float R = radius * unit;
  float ruv = R * p11 / max(pw3 * P.z + pw4, 1e-4) * 0.5;
  if (ruv < texel.y * 1.5) { gl_FragColor = vec4(1.0, iD, 0.0, 1.0); return; }
  ruv = min(ruv, 0.09);
  vec2 tx = vec2(texel.x * 2.0, 0.0), ty = vec2(0.0, texel.y * 2.0);
  vec3 Pr = viewAt(vUv + tx), Pl = viewAt(vUv - tx), Pu = viewAt(vUv + ty), Pd = viewAt(vUv - ty);
  vec3 dx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? Pr - P : P - Pl;
  vec3 dy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? Pu - P : P - Pd;
  vec3 n = normalize(cross(dx, dy));
  // (turned by one of sixteen angles in a 4 x 4 pattern fixed to the screen, which the blur averages)
  vec2 c4 = mod(floor(gl_FragCoord.xy), 4.0);
  float turn = 6.2831853 * (c4.x + 4.0 * c4.y) / 16.0;
  // (a depth comes in steps, coarser the further off, some tenths of a millimetre over the desk and more than one across the
  // room: to the nearest samples, a few millimetres away, such a step was a slope, and a flat wall came out in a plaid)
  float step_ = unit * 2.2 * min(1.0, d * d / 2.7e7), occ = 0.0;
  for (int i = 0; i < N; i++) {
    float a = (float(i) + 0.6) / float(N);
    float th = a * 31.4159265 + turn;
    vec2 off = vec2(cos(th) * p00 / p11, sin(th)) * (a * ruv);
    if (texture2D(tGlass, vUv + off).r > 0.5) continue;
    vec3 v = viewAt(vUv + off) - P;
    float vv = dot(v, v) / (R * R);
    float f = max(0.0, 1.0 - vv);
    occ += max(0.0, (dot(n, v) - step_) / (length(v) + 1e-4) - 0.14) * f * f;
  }
  vec2 wp = vec2(W.x, -W.y);
  float page = max(onPage(wp, pg0o, pg0a, pg0b), onPage(wp, pg1o, pg1a, pg1b));
  float dark = sun > 0.0 && page < 1.0 ? windowShadow(P, n, r, c4) * (1.0 - page) : 0.0;
  gl_FragColor = vec4(clamp(1.0 - strength * occ * 2.6 / float(N), 0.2, 1.0), iD, dark, 1.0);   // (in the narrowest gap a little still comes, from wall to wall)
}`;
const BLUR_FS = `
uniform sampler2D tAO;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tAO, vUv);
  vec2 sum = vec2(0.0);
  float w = 0.0;
  // (alpha: 0 the balcony's iron, half what is next to it, in whose half-size pixels it has a part)
  for (int i = 0; i < 8; i++) { int j = i < 4 ? i : i + 1; if (texture2D(tAO, vUv + vec2(float(j % 3) - 1.0, float(j / 3) - 1.0) * texel).a < 0.25) c.a = min(c.a, 0.5); }
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    vec3 s = texture2D(tAO, vUv + vec2(float(x), float(y)) * texel).rgb;
    float k = max(0.0, 1.0 - abs(s.g - c.g) * 28.0 / max(c.g, 0.3));
    sum += s.rb * k; w += k;
  }
  vec2 v = w > 0.01 ? sum / w : c.rb;
  gl_FragColor = vec4(v.x, c.g, v.y, c.a);
}`;
// the picture at the passes' size, the shade laid in (less on what is bright of itself: flames,
// glints. Never on paper, however pale: told by brightness alone, the light grain of a printed page
// took less shade than its dark grain and stood out in streaks on the book risen, and the page came
// out otherwise than the reader shows it, whose light is taken from blank paper. So only what is
// all but white, or bright and as warm as a flame); the daylight that is cut off the cooler part of it
// (nor on the crystals, g: glass takes no shade of its own. Told by depth alone, a spike nearer the
// window laid a dark band on those behind it, and the passes' half pixels stepped its edges)
const SHADE = `
uniform float winK;
uniform sampler2D tGlass;
vec3 shaded(vec3 c, vec4 a, float g) {
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  float own = max(max(smoothstep(0.975, 1.0, l), smoothstep(0.62, 0.8, l) * smoothstep(0.36, 0.52, c.r - c.b)), g);
  float ao = mix(a.r, 1.0, own);
  float cut = a.b * winK * (1.0 - own);
  return c * ao * (1.0 - cut * vec3(0.94, 1.0, 1.08));
}`;
const DOWN_FS = `
uniform sampler2D tScene, tAO;
uniform vec2 texel;
varying vec2 vUv;
${SHADE}
void main() {
  vec4 s = vec4(0.0);
  for (int i = 0; i < 4; i++) s += texture2D(tScene, vUv + (vec2(float(i & 1), float(i >> 1)) - 0.5) * texel);
  s *= 0.25;
  gl_FragColor = vec4(shaded(s.rgb, texture2D(tAO, vUv), texture2D(tGlass, vUv).r), s.a);
}`;
// where the eye is focused (dioptres), easing toward what is at the point looked at
const FOCUS_FS = `
uniform sampler2D tAO, tPrev;
uniform vec2 at, texel;
uniform float ease;
void main() {
  float m = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) m = max(m, texture2D(tAO, at + vec2(float(x), float(y)) * texel * 5.0).g);
  gl_FragColor = vec4(mix(texture2D(tPrev, vec2(0.5)).r, m, ease), 0.0, 0.0, 1.0);
}`;
// what is out of focus gathered over its circle of confusion (K px a dioptre); what is nearer than the
// point may spread over what is behind it, never the other way
const DOF_FS = `
uniform sampler2D tColor, tAO, tFocus;
uniform vec2 texel;
uniform float K, maxR, iNear;
varying vec2 vUv;
const int N = 18;
void main() {
  float iF = texture2D(tFocus, vec2(0.5)).r;
  vec4 c0 = texture2D(tColor, vUv), here = texture2D(tAO, vUv);
  float iD = here.g;
  // (the balcony's iron kept sharp, and out of the blur of the city behind: spread over that it stood in a grey haze, which
  // as the head moved was carried off with the city, ISSUE-60)
  if (here.a < 0.25) { gl_FragColor = vec4(c0.rgb, 0.0); return; }
  float coc = min(maxR, K * abs(iF - iD));
  float near = min(maxR, K * max(0.0, iNear - iF));
  float R = max(coc, near);
  if (R < 0.6) { gl_FragColor = vec4(c0.rgb, 0.0); return; }
  float own = here.a < 0.75 ? 0.02 : 1.0, wsum = own, over = 0.0;
  vec3 sum = c0.rgb * own;
  for (int i = 0; i < N; i++) {
    float r = sqrt((float(i) + 0.5) / float(N)) * R;
    float th = float(i) * 2.39996323;
    vec2 uv = vUv + vec2(cos(th), sin(th)) * r * texel;
    vec4 there = texture2D(tAO, uv);
    if (there.a < 0.95) continue;
    float iS = there.g;
    float cs = min(maxR, K * abs(iF - iS));
    bool front = iS > iD + 0.03;
    if (!front) cs = min(cs, coc);
    float w = smoothstep(r - 0.9, r + 0.4, cs);
    sum += texture2D(tColor, uv).rgb * w;
    wsum += w;
    if (front) over += w;
  }
  gl_FragColor = vec4(sum / wsum, max(smoothstep(0.3, 1.1, coc), min(1.0, over * 2.5 / float(N))));
}`;
const BRIGHT_FS = `
uniform sampler2D tSrc;
uniform vec2 texel;
uniform float from;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) c += texture2D(tSrc, vUv + (vec2(float(i & 1), float(i >> 1)) - 0.5) * texel).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * (max(0.0, l - from) / max(l, 1e-3)), 1.0);
}`;
const SPREAD_FS = `
uniform sampler2D tSrc, tAdd;
uniform vec2 texel;
uniform float keep;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  for (int i = 0; i < 4; i++) c += texture2D(tSrc, vUv + (vec2(float(i & 1), float(i >> 1)) * 2.0 - 1.0) * texel).rgb;
  gl_FragColor = vec4(c / 8.0 + texture2D(tAdd, vUv).rgb * keep, 1.0);
}`;
// What a photograph does to a room and a drawing of one does not: the shades fall together toward the dark and lose their
// colour there, the lights roll off, the corners a little darker, a trace of grain (which also hides the steps of 8 bits on
// a plain wall). grade: how much of the curve, of the colour lost in the dark, of the corners, of the grain; 0 over the page
const GRADE = `
uniform vec4 grade;
vec3 graded(vec3 c, float a, vec2 uv) {
  if (grade.x <= 0.0 || a < 0.99) return c;
  vec3 x = clamp(c, 0.0, 1.0);
  c = mix(c, x * x * (3.0 - 2.0 * x), grade.x);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.0 - grade.y * (1.0 - smoothstep(0.0, 0.42, l)));
  vec2 q = uv - 0.5;
  c *= 1.0 - grade.z * smoothstep(0.12, 0.62, dot(q, q));
  float g = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) + fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 1.0;
  return max(c + g * grade.w * (0.35 + 0.65 * sqrt(clamp(l, 0.0, 1.0))), vec3(0.0));
}`;
const OUT_FS = `
uniform sampler2D tScene, tAO, tDof, tBloom;
uniform float glare;
varying vec2 vUv;
${SHADE}
${GRADE}
void main() {
  vec4 s = texture2D(tScene, vUv);
  vec3 c = shaded(s.rgb, texture2D(tAO, vUv), texture2D(tGlass, vUv).r);
  vec4 d = texture2D(tDof, vUv);
  c = mix(c, d.rgb, d.a);
  c += texture2D(tBloom, vUv).rgb * glare * max(vec3(0.0), s.a - c);
  gl_FragColor = vec4(graded(c, s.a, vUv), s.a);
}`;

// a frame mixed with the one before, taken where each point of it then was (the camera having moved):
// not where it was not then seen, and never far from what the frame has about it
const MOVERS = 6;
const MIX_FS = `
#define MOVERS ${MOVERS}
uniform sampler2D tCur, tHist, tDepth, tAO, tAOPrev;
uniform mat4 invVP, prevVP, prevView;
uniform vec3 eye, slope;                            // (slope: how the view out of the window has moved against the way one looks since the last frame, outdoor.js)
uniform vec2 texel, aoTexel;
uniform float alpha, prevEyeZ, unit, loose, outY, settle, going;   // (going: the view moves)
uniform vec4 less;                                  // (the frame has fewer pixels than the window: how many across and up, and where in its pixels it was drawn; 0: as many)
uniform vec4 roomOrg;
// (what moves of itself, not with the view: where it is and was on the window, uv x0 y0 x1 y1; and how far about it its shadow and its
// light reach, uv, and whether it is large)
uniform vec4 movers[MOVERS], about[MOVERS];
uniform int moverN;
varying vec2 vUv;
// (the history by Catmull-Rom: plain bilinear, carried frame after frame, would soften everything)
vec3 sharp(vec2 uv) {
  vec2 size = 1.0 / texel, at = uv * size, c = floor(at - 0.5) + 0.5, f = at - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
  vec2 a = (c - 1.0) * texel, b = (c + w2 / w12) * texel, d = (c + 2.0) * texel;
  vec3 sum = texture2D(tHist, vec2(b.x, a.y)).rgb * (w12.x * w0.y) + texture2D(tHist, vec2(a.x, b.y)).rgb * (w0.x * w12.y)
    + texture2D(tHist, b).rgb * (w12.x * w12.y) + texture2D(tHist, vec2(d.x, b.y)).rgb * (w3.x * w12.y) + texture2D(tHist, vec2(b.x, d.y)).rgb * (w12.x * w3.y);
  return max(vec3(0.0), sum / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y));
}
${AWAY}
void main() {
  bool fewer = less.x > 0.0;
  // (where this point lies on the frame, in its pixels, and on it, uv)
  vec2 q = vUv * less.xy + less.zw, here = fewer ? q / less.xy : vUv, by = fewer ? 1.0 / less.xy : texel;
  vec4 c = texture2D(tCur, here);
  // (at an edge, by what is nearer: a rail against the sky goes with the rail, its soft edge with it)
  float dz = 1.0;
  for (int i = 0; i < 5; i++) dz = min(dz, texture2D(tDepth, here + (i == 4 ? vec2(0.0) : vec2(float(i & 1) * 2.0 - 1.0, float(i >> 1) * 2.0 - 1.0)) * by).r);
  vec4 w = invVP * vec4(vUv * 2.0 - 1.0, dz * 2.0 - 1.0, 1.0);
  w /= w.w;
  // (what is seen out of the window, marked so by the shade's pass, is as far off as can be: where it
  // then was goes by the way one looks, not by where the pane is)
  bool outdoors = away((w.xyz - roomOrg.xyz) * roomOrg.w, outY);
  vec3 way = normalize(w.xyz - eye);
  way.xz = way.xz * slope.x + slope.yz * max(way.y, 0.0);
  vec4 p = outdoors ? prevVP * vec4(way, 0.0) : prevVP * w;
  vec2 uv = p.xy / p.w * 0.5 + 0.5;
  // how near it then was (dioptres), against what then stood there and round about
  float then = 1000.0 / max((prevEyeZ - (prevView * w).z) / unit, 60.0), lo = 1e3, hi = 0.0;
  for (int i = 0; i < 5; i++) {
    vec2 o = i == 4 ? vec2(0.0) : vec2(i < 2 ? float(i) * 2.0 - 1.0 : 0.0, i < 2 ? 0.0 : float(i - 2) * 2.0 - 1.0);
    float g = texture2D(tAOPrev, uv + o * aoTexel).g;
    lo = min(lo, g); hi = max(hi, g);
  }
  // (a rail thinner than the shade's pixels is missed by them from one frame to the next: past the window all is let pass)
  bool past = (w.y - roomOrg.y) * roomOrg.w > outY - 9.0;
  float a = alpha, slack = 0.03 * then + 0.015;
  bool hidden = outdoors ? lo > then * 1.6 + 0.2 : !past && (then < lo - slack || then > hi + slack);
  vec3 mn = c.rgb, mx = c.rgb, alone = c.rgb;
  if (fewer) {
    // Fewer pixels than the window's, each frame's a little elsewhere: a pixel of the window is made of those of them that fall near it, and the
    // frame counts for as much as they are near; over a few frames all of the window's are filled, as fine as if each had been drawn whole
    ivec2 at = ivec2(floor(q)), end = ivec2(less.xy) - 1;
    vec3 sum = vec3(0.0), wide = vec3(0.0); float near = 0.0, all = 0.0; mn = vec3(1e3); mx = vec3(-1e3);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 i = clamp(at + ivec2(x, y), ivec2(0), end);
      vec3 s = texelFetch(tCur, i, 0).rgb;
      vec2 d = (vec2(i) + 0.5 - q) * by / texel;           // (px of the window)
      float dd = dot(d, d), k = exp(-5.0 * dd), w1 = exp(-1.6 * dd);
      sum += s * k; near += k; wide += s * w1; all += w1; mn = min(mn, s); mx = max(mx, s);
    }
    c.rgb = sum / max(near, 1e-4); alone = wide / all;
    a = min(1.0, a * near * 1.8);
  }
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) a = 1.0;
  // (what was hidden then: its colour held to what is about it now, but still mixed: taken bare, each frame's hair's breadth
  // of a shift showed along every outline, a book's top against the window most)
  else if (hidden) a = max(a, 0.3);
  if (!fewer) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 s = texture2D(tCur, vUv + vec2(float(x), float(y)) * texel).rgb;
    mn = min(mn, s); mx = max(mx, s);
  }
  // (far off, past the rail: nothing let by that is not about it now, or the ironwork leaves its shade behind on the sky and the trees)
  // (nor where something nearer stood close by a frame ago and does not now: of what is thin no tap need fall on it squarely, and a candle's
  // tip left its colour up the ceiling behind it)
  bool bared = going > 0.5 && hi > then * 1.2 + slack;
  // (and the faster it all goes by, the less: a trace of what had passed, let by, stayed on plain plaster for a dozen frames)
  float slk = hidden || outdoors || bared ? 0.0 : mix(0.05, 0.01, smoothstep(1.0, 4.0, length((uv - vUv) / texel))) + loose;
  // (what moves of itself is not where the view alone would have it: there the frame as it is, its light and shade about it nearly so)
  for (int i = 0; i < MOVERS; i++) {
    if (i >= moverN) break;
    vec4 m = movers[i], g = about[i];
    vec2 d = max(max(m.xy - vUv, vUv - m.zw), vec2(0.0));
    if (d.x > g.x || d.y > g.y) continue;
    a = max(a, d.x + d.y > 0.0 ? min(settle, 0.5) : min(settle, g.z));
    if (settle > 0.3) slk = 0.0;
  }
  // (loose: at rest, the same picture again and again, each a hair off the last: more of what they had)
  // (where little is mixed: made of more of them, or the place of each frame in its pixels would show)
  c.rgb = mix(c.rgb, alone, smoothstep(0.2, 0.6, a));
  vec3 h = clamp(sharp(uv), mn - slk, mx + slk);
  gl_FragColor = vec4(mix(h, c.rgb, a), c.a);
}`;
const COPY_FS = 'uniform sampler2D tSrc; varying vec2 vUv; void main() { gl_FragColor = texture2D(tSrc, vUv); }';

// a part of the window drawn finer (the reading glass): shaded and its glare laid as the window's
// own picture was (part: where it lies on that, uv x, y, w, h)
const PART_FS = `
uniform sampler2D tScene, tAO, tBloom;
uniform float glare;
uniform vec4 part;
varying vec2 vUv;
${SHADE}
${GRADE}
void main() {
  vec4 s = texture2D(tScene, vUv);
  vec2 w = part.xy + vUv * part.zw;
  vec3 c = shaded(s.rgb, texture2D(tAO, w), texture2D(tGlass, w).r);
  c += texture2D(tBloom, w).rgb * glare * max(vec3(0.0), s.a - c);
  gl_FragColor = vec4(graded(c, s.a, w), s.a);
}`;

export const GRADED = [.36, .28, .18, .012];
export function makePost() {
  const geo = new THREE.PlaneGeometry(2, 2), eye = new THREE.Camera(), stage = new THREE.Scene();
  const quad = new THREE.Mesh(geo);
  quad.frustumCulled = false;
  stage.add(quad);
  const mat = (fs, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: fs,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const u = (v) => ({ value: v });
  const M = {
    ao: mat(AO_FS, { tDepth: u(null), tGlass: u(null), invProj: u(new THREE.Matrix4()), invView: u(new THREE.Matrix4()), view: u(new THREE.Matrix4()), proj: u(new THREE.Matrix4()), roomOrg: u(new THREE.Vector4()), winBox: u(new THREE.Vector4()), winY: u(0), sun: u(0), outY: u(0), eyeZ: u(0), unit: u(1), radius: u(60), p00: u(1), p11: u(1), pw3: u(0), pw4: u(1), strength: u(1), texel: u(new THREE.Vector2()), pg0o: u(new THREE.Vector3()), pg0a: u(new THREE.Vector3()), pg0b: u(new THREE.Vector3()), pg1o: u(new THREE.Vector3()), pg1a: u(new THREE.Vector3()), pg1b: u(new THREE.Vector3()) }),
    blur: mat(BLUR_FS, { tAO: u(null), texel: u(new THREE.Vector2()) }),
    down: mat(DOWN_FS, { tScene: u(null), tAO: u(null), tGlass: u(null), texel: u(new THREE.Vector2()), winK: u(0) }),
    focus: mat(FOCUS_FS, { tAO: u(null), tPrev: u(null), at: u(new THREE.Vector2()), texel: u(new THREE.Vector2()), ease: u(1) }),
    dof: mat(DOF_FS, { tColor: u(null), tAO: u(null), tFocus: u(null), texel: u(new THREE.Vector2()), K: u(0), maxR: u(0), iNear: u(0) }),
    bright: mat(BRIGHT_FS, { tSrc: u(null), texel: u(new THREE.Vector2()), from: u(.8) }),
    spread: mat(SPREAD_FS, { tSrc: u(null), tAdd: u(null), texel: u(new THREE.Vector2()), keep: u(1) }),
    out: mat(OUT_FS, { tScene: u(null), tAO: u(null), tGlass: u(null), tDof: u(null), tBloom: u(null), glare: u(0), winK: u(0), grade: u(new THREE.Vector4()) }),
    mix: mat(MIX_FS, { less: u(new THREE.Vector4()), settle: u(1), moverN: u(0), movers: u(Array.from({ length: MOVERS }, () => new THREE.Vector4())), about: u(Array.from({ length: MOVERS }, () => new THREE.Vector4())), tCur: u(null), tHist: u(null), tDepth: u(null), tAO: u(null), tAOPrev: u(null), eye: u(new THREE.Vector3()), slope: u(new THREE.Vector3(1, 0, 0)), going: u(0), invVP: u(new THREE.Matrix4()), prevVP: u(new THREE.Matrix4()),
      prevView: u(new THREE.Matrix4()), texel: u(new THREE.Vector2()), aoTexel: u(new THREE.Vector2()), loose: u(0), outY: u(0), roomOrg: u(new THREE.Vector4()), alpha: u(1), prevEyeZ: u(0), unit: u(1) }),
    copy: mat(COPY_FS, { tSrc: u(null) }),
    part: mat(PART_FS, { tScene: u(null), tAO: u(null), tGlass: u(null), tBloom: u(null), glare: u(0), winK: u(0), grade: u(new THREE.Vector4()), part: u(new THREE.Vector4()) }),
  };
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  const clearWas = new THREE.Color();
  black.needsUpdate = true;
  const unshaded = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  unshaded.needsUpdate = true;
  const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
  let T = null, last = 0, fresh = true, flip = 0, release = 0;
  // (the view of the frame before; how many frames it has stayed still; the history good)
  const was = { VP: new THREE.Matrix4(), view: new THREE.Matrix4(), eyeZ: 0 }, VP = new THREE.Matrix4();
  let still = 0, kept = false, seen = false, side = 0;
  const innerWidthHeight = { x: 1, y: 1 };
  const STILL = 16;                                 // frames after the view stops until the picture is as fine as it gets: the mean of about so many, each a part of a pixel off the last
  // The scene at LOW of the window's width and height (half its pixels) while the view moves faster than FAST css px a frame: a Retina
  // window's scene is most of a frame's cost, and a picture sliding past at that speed does not show its last pixels. At rest or moving
  // slowly (the study's sway, the first and last of a glide) it is drawn whole as ever.
  const LOW = .7, FAST = 4, FADE = 5;
  // Up in the study, on a dense screen, the scene is drawn at LESS of the window's width and height, one sample a pixel, and the window's own
  // pixels are filled from the frames before (`fewer`, MIX_FS): half the pixels to work out, 60 frames a second where there were 36. Come to rest,
  // it is drawn whole again and laid over that over some twenty frames, or gold letters and edges stayed soft for as long as one looked at them
  const LESS = .7, RESTED = 5;
  // (the frames at the edge of that speed, between a quarter and four times it, keep the picture they draw for the next to be mixed with, and
  // the five frames after the scene changed its size are mixed with it, more and more of the new: it comes to full size, or goes down, without a step)
  let fade = 0, wasLow = false, alone = false, turn = 0, rest = 6;
  // where in the pixel each frame is drawn (Halton, 2 and 3): over a few frames each edge is seen at many places in its pixels, and what is
  // finer than a pixel (a rail, a gilt fillet, a line of tooling) no longer comes and goes as the view moves
  const halton = (i, b) => { let f = 1, q = 0; while (i > 0) { f /= b; q += f * (i % b); i = Math.floor(i / b); } return q; };
  const OFF = Array.from({ length: 16 }, (_, i) => [halton(i + 1, 2) - .5, halton(i + 1, 3) - .5]);
  const proj0 = new THREE.Matrix4();
  // What moved of itself since the last whole frame (a crystal spun, the watch turned over, a book on its way): every mesh whose own place in
  // the world changed, found by looking, so that nothing need say so; as boxes on the window, those that meet made one.
  // The history knows only the camera's way: mixed with it, these left themselves behind (ISSUE-59)
  let places = new Map(), stir = 1e3, stirred = [];
  const _s = new THREE.Sphere(), _c = new THREE.Vector4(), _was = new THREE.Matrix4(), SMALL = 60;   // (css px: a balance wheel, which never rests, is not to keep the picture from settling)
  function boxOf(o, M, VP_, k, box) {
    _s.copy(o.geometry.boundingSphere).applyMatrix4(M);
    _c.set(_s.center.x, _s.center.y, _s.center.z, 1).applyMatrix4(VP_);
    if (_c.w <= 0) return;
    const e = k.elements, x = _c.x / _c.w * .5 + .5, y = _c.y / _c.w * .5 + .5, rx = _s.radius * Math.abs(e[0]) / _c.w * .5, ry = _s.radius * Math.abs(e[5]) / _c.w * .5;
    if (!(rx < 4)) return;
    box[0] = Math.min(box[0], x - rx); box[1] = Math.min(box[1], y - ry); box[2] = Math.max(box[2], x + rx); box[3] = Math.max(box[3], y + ry);
  }
  function movedIn(scene, cam, VPnow, VPwas, reach) {
    const next = new Map(), out = [];
    scene.traverseVisible((o) => {
      if (!o.isMesh || !o.geometry) return;
      const e = o.matrixWorld.elements; let p = places.get(o);
      if (p) {
        let d = 0;
        for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(e[i] - p[i]));
        if (d > 1e-4) {
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          const b = [9, 9, -9, -9];
          boxOf(o, o.matrixWorld, VPnow, cam.projectionMatrix, b); boxOf(o, _was.fromArray(p), VPwas, cam.projectionMatrix, b);
          if (b[2] > 0 && b[0] < 1 && b[3] > 0 && b[1] < 1) out.push(b);
          p.set(e);
        }
      } else p = Float64Array.from(e);                 // (as exact as its matrix: rounded to halves of that, whatever stood 2,000 px off had “moved” in every frame, and the whole room was never smoothed)
      next.set(o, p);
    });
    places = next;
    const join = (i, j) => { const a = out[i], b = out[j]; out[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; out.splice(j, 1); };
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < out.length; i++) for (let j = out.length - 1; j > i; j--) {
        const a = out[i], b = out[j];
        if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) { join(i, j); again = true; }
      }
    }
    while (out.length > MOVERS) join(0, 1);
    return out.map((b) => {
      const w = (b[2] - b[0]) * innerWidth, h = (b[3] - b[1]) * innerHeight, large = Math.max(w, h) > SMALL;
      // (reach: how far, css px, a crystal's rays go over the desk)
      const far = !large ? 2 : Math.max(24, .3 * Math.max(w, h), ...reach.filter((r) => r.x > b[0] * innerWidth && r.x < b[2] * innerWidth && r.y > b[1] * innerHeight && r.y < b[3] * innerHeight).map((r) => r.far));
      return { box: b, large, far };
    });
  }

  function drop() {
    if (!T) return;
    for (const t of Object.values(T).flat()) if (t?.isWebGLRenderTarget) t.dispose();
    T.scene.depthTexture.dispose();
    T.fine?.depthTexture.dispose();
    T.lo?.depthTexture.dispose();
    T.less?.depthTexture.dispose();
    T = null; places = new Map();
  }
  // the targets for a window of this many device pixels, dpr of them to a css pixel
  function sized(W, H, dpr) {
    const k = Math.max(1, Math.min(2, dpr)) * 2;
    const w = Math.max(2, Math.round(W / k)), h = Math.max(2, Math.round(H / k));
    if (T && T.W === W && T.H === H && T.w === w) return T;
    drop();
    const depth = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    // (twice over on a dense screen, four times on an ordinary one: four on a Retina window cost the
    // frames its sixty a second, and its pixels are fine enough without)
    const full = new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType, samples: dpr >= 1.5 ? 2 : 4, depthTexture: depth });
    const levels = [1, 2, 3].map((i) => target(Math.max(1, w >> i), Math.max(1, h >> i)));
    const back = [1, 2].map((i) => target(Math.max(1, w >> i), Math.max(1, h >> i)));
    const whole = () => target(W, H, { type: THREE.UnsignedByteType });
    T = { W, H, w, h, scene: full, ao: target(w, h), aoPrev: target(w, h), soft: target(w, h), color: target(w, h), dof: target(w, h), levels, back,
      focus: [target(1, 1), target(1, 1)], comp: whole(), hist: [whole(), whole()] };
    fresh = true; kept = seen = false;
    return T;
  }
  // the scene again at four samples a pixel (made when first wanted): where the picture lies still on a
  // dense screen, whose usual two make a thin edge stepped and soft; moving, the frames count
  const finer = (t) => t.fine || (t.fine = new THREE.WebGLRenderTarget(t.W, t.H, { type: THREE.UnsignedByteType, samples: 4,
    depthTexture: new THREE.DepthTexture(t.W, t.H, THREE.UnsignedIntType) }));
  // the scene at a part of the window's pixels, for the frames in which the view moves fast (made when first wanted): see LOW
  const lower = (t) => t.lo || (t.lo = new THREE.WebGLRenderTarget(Math.round(t.W * LOW), Math.round(t.H * LOW), { type: THREE.UnsignedByteType,
    samples: t.scene.samples, depthTexture: new THREE.DepthTexture(Math.round(t.W * LOW), Math.round(t.H * LOW), THREE.UnsignedIntType) }));
  // ... and at LESS of them, one sample each, with the same picture shaded and graded (made when first wanted)
  function lesser(t) {
    if (!t.less) {
      const w = Math.round(t.W * LESS), h = Math.round(t.H * LESS);
      t.less = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
      t.lessComp = target(w, h, { type: THREE.UnsignedByteType });
    }
    return t.less;
  }
  const small = (t) => !!t.last && (t.last === t.lo || t.last === t.less);
  const pass = (gl, m, to) => { quad.material = m; gl.setRenderTarget(to); gl.render(stage, eye); };
  // how far the view went since the last frame: the most any of ten points (the middle and four about it, at two depths before the eye)
  // moved on the window, in css px
  const _p = new THREE.Vector4(), _n = new THREE.Vector4(), _iv = new THREE.Matrix4();
  function drift(VP_, was_, css) {
    _iv.copy(was_.view).invert();
    let m = 0;
    for (const zv of [-1200, -3000]) for (let i = 0; i < 5; i++) {
      _p.set(i === 4 ? 0 : (i & 1 ? .35 : -.35) * css.x, i === 4 ? 0 : (i & 2 ? .35 : -.35) * css.y, zv, 1).applyMatrix4(_iv);
      _n.copy(_p).applyMatrix4(was_.VP); const wx = _n.x / _n.w, wy = _n.y / _n.w;
      _n.copy(_p).applyMatrix4(VP_);
      m = Math.max(m, Math.hypot((_n.x / _n.w - wx) * css.x / 2, (_n.y / _n.w - wy) * css.y / 2));
    }
    return m;
  }
  return {
    // the shaders built and the targets laid before they are needed (no hitch as the camera rises)
    warm(gl, W, H, dpr) {
      clearTimeout(release);
      const t = sized(W, H, dpr);
      if (dpr >= 1.5) for (const s of [lower(t), lesser(t), t.lessComp]) gl.initRenderTarget(s);   // (the smaller scenes too: laid, not in the middle of the first flight)
      for (const m of Object.values(M)) { quad.material = m; gl.compile(stage, eye); }
      gl.setRenderTarget(null);
    },
    // gone down from the study: the targets let go after a while
    idle() { clearTimeout(release); release = setTimeout(drop, 30000); },
    // `scene` as `cam` sees a part of the window, drawn into `fine` and laid into `to`: with the shade
    // and glare of the last draw of the whole (shade: false, without)
    enlarge(gl, scene, cam, fine, to, part, shade) {
      gl.setRenderTarget(fine);
      gl.render(scene, cam);
      const t = shade ? T : null, m = M.part.uniforms;
      m.tScene.value = fine.texture;
      m.tAO.value = t ? t.aoPrev.texture : unshaded;
      m.tGlass.value = t ? M.out.uniforms.tGlass.value : black;
      m.tBloom.value = t ? t.back[0].texture : black;
      m.glare.value = t ? M.out.uniforms.glare.value : 0;
      if (t) m.grade.value.copy(M.out.uniforms.grade.value); else m.grade.value.set(0, 0, 0, 0);
      m.winK.value = t ? M.out.uniforms.winK.value : 0;
      m.part.value.set(...part);
      pass(gl, M.part, to);
      gl.setRenderTarget(null);
    },
    // shaders of `obj` made for the scene's own target (a program is made for the target drawn into, the window's or a texture's: compiled
    // for the other, it was made again as the first frame drew it, a tenth of a second)
    compile(gl, obj, cam, scene) {
      if (T) gl.setRenderTarget(T.scene);
      try { gl.compile(obj, cam, scene); } finally { gl.setRenderTarget(null); }
    },
    // the same made off the main thread (KHR_parallel_shader_compile): resolved when they can be drawn with, or after 4 s whatever
    // (a material disposed of meanwhile leaves three's own promise unresolved)
    compileSoon(gl, obj, cam, scene) {
      let p;
      if (T) gl.setRenderTarget(T.scene);
      try { p = gl.compileAsync ? gl.compileAsync(obj, cam, scene) : void gl.compile(obj, cam, scene); } finally { gl.setRenderTarget(null); }
      return Promise.race([Promise.resolve(p).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    },
    // whether the scene's target is still as the last draw left it (see o.region)
    holds: (W, H) => !!T && T.W === W && T.H === H && !small(T),
    // the view just come to rest: a few frames more to lay the history by
    // (and the frames not yet drawn at full size: the last drawn small, or still being mixed with it)
    // the next frame drawn whole and alone, not mixed with the picture the flight left (a still of it is taken to be handed to the reader's page,
    // which must be the page's to the pixel)
    settle() { fade = 0; wasLow = false; kept = false; alone = true; },
    converging: () => (still > 0 && still < rest) || (T && T.last === T.less && !still) || (kept && stir < STILL - 1) || wasLow || fade > 0,
    // (for tests: how long the view has been still, how long nothing large has moved in it, what did)
    state: () => ({ still, stir, moved: stirred }),
    // whether the last frame's view was the one before it (what is drawn now, if no more has moved, is a still picture)
    rested: () => still > 0,
    // draws `scene` as seen by `cam` to the window. o: k, how far the effects are in (0..1); dofK the
    // depth of field's; steady, frames mixed with those before while the view moves; unit,
    // world px a mm; roomOrg, the room's origin (xyz) and 1/unit (w); outY, the window's view (mm);
    // win, the window's opening {x0, x1, z0, z1} and winY its wall (mm); at, the point looked at (uv);
    // dof, off or on; night, 0..1; low, whether the scene may be drawn smaller while the view moves fast (the camera's flights, not the desk behind the pages);
    // slope, how what lies far off out of the window is drawn from where the eye is (outdoor.js);
    // reach, [{x, y, z, far}]: what throws light about it as it turns, and how far (world px);
    // astir, something in it is on its way though the view is still (a book brought): not the four samples a still picture is given
    render(gl, scene, cam, o) {
      clearTimeout(release);
      const size = gl.getDrawingBufferSize(new THREE.Vector2());
      const t = sized(size.x, size.y, size.x / Math.max(1, innerWidth));
      const now = performance.now(), dt = Math.min(.25, Math.max(0, (now - last) / 1000));
      last = now;
      // (o.region, css px: only that of the scene drawn again, the rest as it was left last time — the
      // caller knows nothing else has changed since, and no other scene has been drawn into it)
      const at = o.region && !small(t) ? o.region : null, px = size.x / Math.max(1, innerWidth);
      VP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      innerWidthHeight.x = innerWidth; innerWidthHeight.y = innerHeight;
      let moved = false;
      for (let i = 0; i < 16; i++) if (Math.abs(VP.elements[i] - was.VP.elements[i]) > 1e-7) { moved = true; break; }
      // (a part drawn again goes where the last whole picture is, which it leaves as it is for the rest)
      const dr = !at && o.low && moved && seen && px >= 1.5 ? drift(VP, was, innerWidthHeight) : 0, slow = o.low === 2 ? 1 : FAST, low = dr > slow;   // (2: walked in at the door, the whole room new to the eye)
      const edge = !at && moved && dr > slow / 4 && dr < slow * 4;
      if (!o.low) { fade = 0; wasLow = false; }                 // (the desk behind the pages: drawn whole, never mixed with a picture of the flights)
      else if (!at) { if (seen && low !== wasLow) fade = FADE; wasLow = low; }
      const mixes = (o.steady ?? o.k > .999) && !at && !alone;
      // (four samples only where the frames are not mixed: sixteen of them, each a part of a pixel off the last, are more than any four)
      const sits = !moved && still >= RESTED, less = mixes && kept && !!o.low && px >= 1.5 && !sits;
      if (less) { fade = 0; wasLow = false; }
      const S = at ? (t.last || t.scene) : less ? lesser(t) : low ? lower(t) : still > 0 && !mixes && !o.astir && px >= 1.5 && size.x * size.y < 9e6 ? finer(t) : t.scene;
      t.last = S;
      if (at) {
        const x0 = Math.max(0, Math.floor(at.x * px)), y0 = Math.max(0, Math.floor(size.y - (at.y + at.h) * px));
        S.scissor.set(x0, y0, Math.max(1, Math.min(size.x - x0, Math.ceil(at.w * px) + 1)), Math.max(1, Math.min(size.y - y0, Math.ceil(at.h * px) + 1)));
      }
      S.scissorTest = !!at;
      gl.setRenderTarget(S);
      rest = less || (mixes && o.low && px >= 1.5) ? RESTED + 24 : mixes ? STILL - 1 : 6;
      alone = false;
      // (nor each frame drawn elsewhere in its pixels while something large moves: what is not mixed would be seen to shake; one of fewer pixels
      // is put back where it belongs)
      const jig = mixes && (stir > 0 || less), pe = cam.projectionMatrix.elements;
      let jx = 0, jy = 0;
      if (jig) {
        [jx, jy] = OFF[turn = (turn + 1) % OFF.length];
        proj0.copy(cam.projectionMatrix);
        for (let i = 0; i < 16; i += 4) { pe[i] += pe[i + 3] * jx * 2 / S.width; pe[i + 1] += pe[i + 3] * jy * 2 / S.height; }
      }
      gl.render(scene, cam);
      if (jig) cam.projectionMatrix.copy(proj0);
      S.scissorTest = false;
      // (where the crystals are, at the passes' size: o.glass, their outlines' meshes)
      let gTex = black;
      if (o.glass?.length) {
        t.glass ||= target(t.w, t.h, { type: THREE.UnsignedByteType });
        gl.setRenderTarget(t.glass);
        const auto = gl.autoClear, alpha = gl.getClearAlpha();
        gl.getClearColor(clearWas);
        gl.setClearColor(0x000000, 0); gl.clear(true, false, false);
        gl.autoClear = false;
        for (const g of o.glass) gl.render(g, cam);
        gl.autoClear = auto; gl.setClearColor(clearWas, alpha);
        gTex = t.glass.texture;
      }
      M.ao.uniforms.tGlass.value = M.down.uniforms.tGlass.value = M.out.uniforms.tGlass.value = gTex;
      const e = cam.projectionMatrix.elements;
      const css = t.w / Math.max(1, innerWidth);                    // (the passes' px to a css px: half)
      const a = M.ao.uniforms;
      a.tDepth.value = S.depthTexture;
      a.invProj.value.copy(cam.projectionMatrix).invert();
      a.invView.value.copy(cam.matrixWorldInverse).invert();
      a.roomOrg.value.copy(o.roomOrg);
      a.outY.value = o.outY;
      a.eyeZ.value = e[11] !== 0 ? -e[15] / e[11] : 1e5;
      a.unit.value = o.unit;
      a.radius.value = 62;
      a.p00.value = e[0]; a.p11.value = e[5]; a.pw3.value = e[11]; a.pw4.value = e[15];
      a.strength.value = 2.3 * o.k;
      a.texel.value.set(1 / t.w, 1 / t.h);
      // (the daylight's shadows: full by day, half gone at dusk, none by night)
      const sun = o.win ? Math.max(0, 1 - o.night * 1.3) * o.k : 0;
      a.sun.value = sun;
      if (o.win) a.winBox.value.set(o.win.x0, o.win.x1, o.win.z0, o.win.z1);
      a.winY.value = o.winY || 0;
      ['pg0o', 'pg0a', 'pg0b', 'pg1o', 'pg1a', 'pg1b'].forEach((k, i) => (o.pages ? a[k].value.copy(o.pages[i]) : a[k].value.set(0, 0, 0)));
      a.view.value.copy(cam.matrixWorldInverse);
      a.proj.value.copy(cam.projectionMatrix);
      M.down.uniforms.winK.value = M.out.uniforms.winK.value = .62 * sun;
      pass(gl, M.ao, t.ao);
      M.blur.uniforms.tAO.value = t.ao.texture;
      M.blur.uniforms.texel.value.set(1 / t.w, 1 / t.h);
      pass(gl, M.blur, t.soft);
      // (twice: the daylight's shadows want a wider smoothing than the rest)
      M.blur.uniforms.tAO.value = t.soft.texture;
      pass(gl, M.blur, t.ao);
      M.down.uniforms.tScene.value = S.texture;
      M.down.uniforms.tAO.value = t.ao.texture;
      M.down.uniforms.texel.value.set(1 / t.w / 2, 1 / t.h / 2);
      pass(gl, M.down, t.color);
      let dof = black;
      const dofK = o.dofK ?? o.k;
      if (o.dof && dofK > .001) {
        const f = M.focus.uniforms;
        f.tAO.value = t.ao.texture;
        f.tPrev.value = t.focus[flip].texture;
        f.at.value.set(o.at[0], o.at[1]);
        f.texel.value.set(1 / t.w, 1 / t.h);
        f.ease.value = fresh ? 1 : 1 - Math.exp(-dt / .2);
        flip = 1 - flip;
        pass(gl, M.focus, t.focus[flip]);
        fresh = false;
        const d = M.dof.uniforms, tall = innerHeight / 900;
        d.tColor.value = t.color.texture;
        d.tAO.value = t.ao.texture;
        d.tFocus.value = t.focus[flip].texture;
        d.texel.value.set(1 / t.w, 1 / t.h);
        d.K.value = 1.5 * tall * css * dofK;
        d.maxR.value = 5.5 * tall * css;
        d.iNear.value = 1000 / 850;
        pass(gl, M.dof, t.dof);
        dof = t.dof.texture;
      } else fresh = true;
      // (the glare: what is brighter than most, spread wider and wider and laid back faintly)
      const b = M.bright.uniforms;
      b.tSrc.value = t.color.texture;
      b.texel.value.set(1 / t.w, 1 / t.h);
      b.from.value = .8 - .1 * o.night;
      pass(gl, M.bright, t.levels[0]);
      const s = M.spread.uniforms;
      for (let i = 1; i < 3; i++) {
        s.tSrc.value = t.levels[i - 1].texture; s.tAdd.value = black; s.keep.value = 0;
        s.texel.value.set(1 / t.levels[i - 1].width, 1 / t.levels[i - 1].height);
        pass(gl, M.spread, t.levels[i]);
      }
      for (let i = 1; i >= 0; i--) {
        const wide = i === 1 ? t.levels[2] : t.back[1];
        s.tSrc.value = wide.texture; s.tAdd.value = t.levels[i].texture; s.keep.value = 1;
        s.texel.value.set(1 / wide.width, 1 / wide.height);
        pass(gl, M.spread, t.back[i]);
      }
      const out = M.out.uniforms;
      out.tScene.value = S.texture;
      out.tAO.value = t.ao.texture;
      out.tDof.value = dof;
      out.tBloom.value = t.back[0].texture;
      out.glare.value = (.1 + .1 * o.night) * o.k;
      out.grade.value.set(...GRADED).multiplyScalar(o.k);
      // (moving, up in the study: mixed with the frames before; come to rest, less and less, then not)
      const eyeZ = a.eyeZ.value;
      still = moved ? 0 : at ? still : Math.min(99, still + 1);
      const steady = mixes;
      if (steady || (!at && (edge || fade > 0))) {
        out.tBloom.value = t.back[0].texture;
        const comp = less ? t.lessComp : t.comp;
        pass(gl, M.out, comp);
        const m = M.mix.uniforms;
        if (less) m.less.value.set(S.width, S.height, jx, jy); else m.less.value.set(0, 0, 0, 0);
        const mv = movedIn(scene, cam, VP, was.VP, (o.reach || []).map((q) => { _c.set(q.x, q.y, q.z, 1).applyMatrix4(VP); return { x: (_c.x / _c.w * .5 + .5) * innerWidth, y: (_c.y / _c.w * .5 + .5) * innerHeight, far: q.far * Math.abs(cam.projectionMatrix.elements[0]) / _c.w * .5 * innerWidth }; }));
        const large = mv.some((q) => q.large);
        if (large) { stir = 0; stirred = mv; } else { stir++; if (stir >= STILL) stirred = mv; else stirred = [...stirred.filter((q) => q.large), ...mv].slice(0, MOVERS); }
        if (large && !moved) still = Math.min(still, 3);
        m.moverN.value = stirred.length;
        stirred.forEach((q, i) => { m.movers.value[i].set(...q.box); m.about.value[i].set(q.far / innerWidth, q.far / innerHeight, q.large ? 1 : .5, 0); });
        m.settle.value = stir ? (stir >= STILL ? 1 : Math.max(moved ? .14 : 0, 1 / (stir + .5))) : 1;
        m.tCur.value = comp.texture;
        m.tHist.value = t.hist[side].texture;
        m.tDepth.value = S.depthTexture;
        m.tAO.value = t.ao.texture;
        m.tAOPrev.value = t.aoPrev.texture;
        // (where the eye is: the point the rays through the picture meet at)
        const P = cam.projectionMatrix.elements;
        m.eye.value.set(-(P[8] * eyeZ + P[12]) / P[0], -(P[9] * eyeZ + P[13]) / P[5], eyeZ).applyMatrix4(a.invView.value);
        m.invVP.value.copy(VP).invert();
        m.going.value = moved ? 1 : 0;
        m.prevVP.value.copy(was.VP);
        const s1 = o.slope, s0 = was.slope;
        if (s1 && s0) m.slope.value.set(s1[0] / s0[0], (s1[1] - s0[1]) / s0[0], (s1[2] - s0[2]) / s0[0]); else m.slope.value.set(1, 0, 0);
        m.prevView.value.copy(was.view);
        m.prevEyeZ.value = was.eyeZ;
        m.loose.value = steady && still > 2 && !o.astir ? .08 : 0;
        m.outY.value = o.outY; m.roomOrg.value.copy(o.roomOrg);
        m.unit.value = o.unit;
        m.texel.value.set(1 / t.W, 1 / t.H);
        m.aoTexel.value.set(1 / t.w, 1 / t.h);
        m.alpha.value = !(kept && seen) ? 1 : steady ? (still ? Math.max(.05, less || !sits ? 1 / (still + 4) : 1 / (still - RESTED + 1.5)) : less ? .12 : .14) : fade > 0 ? 1 - fade / (FADE + 1) : 1;
        if (!at && fade > 0) fade = moved ? fade - 1 : Math.max(0, fade - 2);      // (twice as fast once the view has stopped: the frame handed over to the reader's page is the new one whole)
        side = 1 - side;
        pass(gl, M.mix, t.hist[side]);
        M.copy.uniforms.tSrc.value = t.hist[side].texture;
        pass(gl, M.copy, null);
        kept = true;
      } else if (at && kept && still >= STILL - 1) {
        // (at rest, a part drawn again — a watch's hand moved: laid into the mean of the frames, which the rest stays)
        pass(gl, M.out, t.comp);
        const to = t.hist[side]; to.scissor.copy(S.scissor); to.scissorTest = true;
        M.copy.uniforms.tSrc.value = t.comp.texture; pass(gl, M.copy, to); to.scissorTest = false;
        M.copy.uniforms.tSrc.value = to.texture; pass(gl, M.copy, null);
      } else {
        pass(gl, M.out, null);
        kept = false;
      }
      was.VP.copy(VP); was.view.copy(cam.matrixWorldInverse); was.eyeZ = eyeZ; was.slope = o.slope; seen = true;
      const ao = t.ao; t.ao = t.aoPrev; t.aoPrev = ao;
    },
    dispose() {
      clearTimeout(release);
      drop();
      geo.dispose(); black.dispose(); unshaded.dispose();
      for (const m of Object.values(M)) m.dispose();
    },
  };
}
