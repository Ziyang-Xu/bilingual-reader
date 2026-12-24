// What makes the study's things look made of what they are: the room as polished things mirror it
// (a papered wall behind, a dim warm ceiling, a tall sash window up to the left in front, a cool
// light off to the right, the lamp), a surface's grain raised a little so the light catches it, and
// the woods themselves, grown from noise: the grain wandering, the broad ribbons of mahogany that
// turn from light to dark, the pores drawn out along it. Shared by book.js's materials, the table
// and desklamp.js. World coordinates: x right, y back (away from you at the study), z up.

// GLSL: after the lamp's (lamp.js, lampAt). camPos: the eye; camOrtho: 1 looking square down (only
// which way the eye is: the room's light does not go by where one looks from); studyTint: the room's
// light as the day goes by; envSky: the sky in the study's window ahead, mirrored. roomOff: 1 where
// the room's own light is switched off (书房光照 off) and the reader's pages are as printed
import { IRR_GLSL } from './irradiance.js?v=1798102428';

export const ROOM_GLSL = `
${IRR_GLSL}
uniform vec3 camPos; uniform float camOrtho, roomOff;
uniform vec3 studyTint, envSky;
uniform vec4 roomOrg, sunDir, winRect, candlePos, studyNight;
uniform vec3 sunCol; uniform float winY, irrEye, irrUp;
uniform vec4 irrMix;   // (the room's even light: how much, how far drawn together; the window's; how much by the lamps)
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
  // (the study's large uninterrupted plate-glass window ahead over the desk: no muntin bars, §7.1)
  vec3 w2 = vec3(0.0, 0.906, 0.423), b2 = vec3(0.0, -0.423, 0.906);
  float d2 = dot(r, w2);
  if (d2 > 0.0) {
    vec2 q = vec2(r.x, dot(r, b2)) / d2;
    float s = 0.02 + rough * 0.5;
    float pane = (1.0 - smoothstep(0.52 - s, 0.52 + s, abs(q.x))) * (1.0 - smoothstep(0.36 - s, 0.36 + s, abs(q.y)));
    c += envSky * (pane * (1.42 - rough) + 0.14 * pow(d2, mix(18.0, 4.0, rough)));
  }
  return c;
}
// The light traced through the room (tools/bake, irradiance.js) in place of the guesses below it, where there is a
// bake of this room. A real room's walls beside a window have a hundredth of what the sill has: the eye takes
// to that, so its even part is drawn together (the power) and the window's share is laid over it.
// irrRel: a surface's day light, of the room's own (studyTint) as 1; irrNight: the candles' and the shelf lamps'
bool baked() { return irrOn > 0.5 && roomOff < 0.5 && roomOrg.w > 0.0; }
vec3 irrMm(vec3 wp) { return (wp - roomOrg.xyz) * roomOrg.w; }
// (the window's reveal lies beyond the traced grid, whose last probes are the ones beside the candles: it saw them
// through the wall. What it has of them comes back off the room)
float niche(vec3 mm) { return 1.0 - 0.8 * smoothstep(winY + 2.0, winY + 60.0, mm.y); }
// the light on one of the room's great flats, traced for itself (irradiance.js: pane, candles, lamps, fill), a negative x
// where the point is on none of them. Only in the shaders of the room's own surfaces (FLATS)
#ifdef FLATS
uniform sampler2D irrFlat; uniform vec4 irrFl[8]; uniform float irrFlOn;
vec4 flatAt(vec4 r, vec2 mm) { return texture(irrFlat, r.xy + mm * r.zw); }
// (the cornice's cove, which the probes behind the plaster left in blotches: between the wall at its foot and the ceiling before
// it, as it is turned; what the air has, from a little out in the room)
bool inCove(vec3 mm, vec3 n) { return mm.z > 1814.0 && mm.z < 1919.5 && n.z < 0.6 && (mm.x < -1326.0 || mm.y > winY - 94.0 || mm.x > 1570.0); }
vec3 offCove(vec3 mm) { return vec3(clamp(mm.x, -1290.0, 1545.0), min(mm.y, winY - 130.0), min(mm.z, 1790.0)); }
// (the edge of the window's lining stands in the opening, where the wall's map has nothing: it has the wall's light beside the
// architrave, there or from over or under it, as the wall behind a rail is black: at the crown over it is the cornice, under it the architrave)
vec4 wallAt(vec4 r, vec2 p) {
  float R = 0.5 * (winRect.y - winRect.x); vec2 c = vec2(winRect.x + R, min(p.y, winRect.w - R)), d = p - c; float l = length(d);
  if (l < R - 34.0 || l > R + 1.0 || p.y < winRect.z) return flatAt(r, p);
  vec2 q = c + d * ((R + 54.0) / l);
  return max(flatAt(r, q), max(flatAt(r, q + vec2(0.0, 42.0)), flatAt(r, q - vec2(0.0, 42.0))));
}
vec4 flatLight(vec3 mm, vec3 n) {
  if (irrFlOn > 0.5) {
    if (inCove(mm, n)) {
      if (n.x < -abs(n.y)) return vec4(-1.0);                // (over the bookcases: that wall was not traced)
      bool front = -n.y > n.x;
      vec4 w = front ? flatAt(irrFl[0], vec2(mm.x, 1804.0)) : flatAt(irrFl[1], vec2(min(mm.y, winY - 12.0), 1804.0));
      vec4 c = flatAt(irrFl[5], vec2(max(mm.x, -1318.0), min(mm.y, winY - 102.0)));
      c.w += 0.55;                                           // (as the ceiling's own, irrRel)
      return mix(w, c, smoothstep(0.1, 0.95, -n.z));
    }
    if (mm.y > winY + 1.0) { if (mm.z > winRect.z - 12.0 && mm.z < winRect.z + 9.0 && n.z > 0.5) return flatAt(irrFl[6], mm.xy); return vec4(-1.0); }
    if (mm.z < -741.0 && n.z > 0.5) return flatAt(irrFl[4], mm.xy);
    if (mm.z > 1917.0 && n.z < -0.7) return flatAt(irrFl[5], mm.xy);
    if (mm.y > winY - 45.0 && mm.z < 96.0 && n.y < 0.2 && n.z < 0.95) return wallAt(irrFl[2], mm.xz);
    if (mm.x < -1376.0 && mm.z < 96.0 && n.x > -0.2 && n.z < 0.95) return flatAt(irrFl[3], mm.yz);
    if (mm.y > winY - 1.4 && n.y < -0.7) return wallAt(irrFl[0], mm.xz);
    if (mm.x < -1418.6 && n.x > 0.7) return flatAt(irrFl[1], mm.yz);
  }
  return vec4(-1.0);
}
#endif
// (the back boards of the bookcases, as they are lit over the books' heads: the probes there are farther apart than that gap is high, and left them black)
#ifdef CASEBACK
#define DIM(e) (0.68 * e)
uniform sampler2D irrFlat; uniform vec4 irrFl[8]; uniform float irrFlOn;
vec4 backLight(vec3 mm) { return irrFlOn > 0.5 && irrFl[7].z > 0.0 ? texture(irrFlat, irrFl[7].xy + mm.yz * irrFl[7].zw) : vec4(-1.0); }
#else
#define DIM(e) e
#endif
// (the window board has fifty times what the desk has: the eye, or a film, bends that over, and does not burn it white)
vec3 shoulder(vec3 c) { return c / (1.0 + 0.32 * max(c.r, max(c.g, c.b))); }
vec3 irrRel(vec3 wp, vec3 n) {
  vec3 mm = irrMm(wp), nn = normalize(n), uvw = irrAt(mm, nn);
#ifdef FLATS
  bool cove = irrFlOn > 0.5 && inCove(mm, nn);
  vec3 air = cove ? offCove(mm) : mm;
  if (cove) uvw = irrAt(air, nn);
#else
  vec3 air = mm;
#endif
#ifdef CASEBACK
  vec4 bl = backLight(mm);
  if (bl.x >= 0.0) {
    vec3 sky = irrSky(mm - vec3(90.0, 0.0, 0.0), nn);
    vec3 c = vec3(1.1, 1.05, 0.98) * (irrMix.x * pow(max(bl.w, 0.002), 0.72 * irrMix.y));   // (drawn together a little more than the room: the eye looking into the dark sees the board there)
    c += shoulder(envSky / max(studyTint, vec3(0.1)) * irrMix.z * bl.x * mix(vec3(1.0), sky / max(dot(sky, vec3(0.2126, 0.7152, 0.0722)), 1e-5), 0.8));
    return c * (1.0 + irrEye);
  }
#endif
  float f = irrEval(texture(irrT5, uvw), nn);
#ifdef FLATS
  // (the even part drawn together as ever, but the shadows in it whole: what the flat has of what the air before it has)
  vec4 fl = flatLight(mm, nn);
  if (fl.x >= 0.0) {
    vec3 sky = irrSky(air, nn);
    float a = clamp(fl.w / max(f, 0.05), 0.0, 1.25);
    if (mm.z > 1917.0 && !cove) a = 0.55 + a;                // (the even light comes off the ceiling itself: what it has of its own)
    vec3 c = vec3(1.1, 1.05, 0.98) * (irrMix.x * pow(max(f, 0.05), irrMix.y) * mix(a, 1.0, 0.12));
    c *= mix(vec3(0.62, 0.52, 0.43), vec3(1.0), niche(mm));
    c += shoulder(envSky / max(studyTint, vec3(0.1)) * irrMix.z * fl.x * mix(vec3(1.0), sky / max(dot(sky, vec3(0.2126, 0.7152, 0.0722)), 1e-5), 0.8 * niche(mm)) * (1.0 - 0.8 * min(1.0, studyNight.x) * smoothstep(winY - 60.0, winY + 20.0, mm.y)));
    return c * (1.0 + irrEye);
  }
#endif
  vec3 c = irrMix.x * vec3(1.1, 1.05, 0.98) * pow(max(f, 0.05), irrMix.y);   // (never none: a probe shut in behind the clock left a black smear on the plaster)
  c *= mix(vec3(0.42, 0.33, 0.25), vec3(1.0), niche(mm));   // (and of the room's own light, only what the walnut opposite throws back)
  if (envSky.r + envSky.g + envSky.b > 0.004) c += shoulder(envSky / max(studyTint, vec3(0.1)) * irrMix.z * irrSky(air, nn) * (1.0 - 0.8 * min(1.0, studyNight.x) * smoothstep(winY - 60.0, winY + 20.0, mm.y)));   // (a night sky hardly tints the reveal beside candles)
  return c * (1.0 + irrEye);                               // (standing at the cases, the eye taken to their dimness)
}
// the lamp's own pool over the desk, seen from the study: its light is held to 1 over the reader's page, so the
// desk under a lit lamp was no brighter than the room (p, n: lamp.js's, y down; none of it at the page)
vec3 lampPool(vec3 p, vec3 n, float seen) {
  if (lampS.w < 0.5 || irrUp < 0.004 || roomOff > 0.5) return vec3(0.0);
  return lampTint * vec3(1.0, 0.9, 0.74) * (irrUp * 1.5 * (1.0 - lampK.w) * lampAt(p, n) * seen);
}
vec3 irrNight(vec3 wp, vec3 n) {
  vec3 c = vec3(0.0);
  if (studyNight.x < 0.004 && studyNight.y < 0.004) return c;
  vec3 nn = normalize(n), uvw = irrAt(irrMm(wp), nn);
  vec2 on = vec2(-1.0);
#ifdef FLATS
  if (irrFlOn > 0.5 && inCove(irrMm(wp), nn)) uvw = irrAt(offCove(irrMm(wp)), nn);
  on = flatLight(irrMm(wp), nn).yz;
#endif
#ifdef CASEBACK
  on = backLight(irrMm(wp)).yz;
#endif
  if (studyNight.x > 0.004) {                              // (by the flame itself the eye is not burnt: drawn together there)
    float q = pow(on.x >= 0.0 ? on.x : irrEval(texture(irrT3, uvw), nn), DIM(0.75));
    c += mix(vec3(1.3, 0.98, 0.68), vec3(1.2, 0.95, 0.72), q / (1.0 + q)) * (studyNight.x * 1.05 * q / (1.0 + 0.55 * q));
  }
  if (studyNight.y > 0.004) c += vec3(1.0, 0.84, 0.62) * (studyNight.y * 1.9 * pow(on.y >= 0.0 ? on.y : irrEval(texture(irrT4, uvw), nn), DIM(0.8)));
  return c * (on.x >= 0.0 ? 1.0 : niche(irrMm(wp)));
}
// The sky through the window, as a surface takes light from a bright pane: strongest on what faces it
// near by (the sill, the reveal, the desk), less on the side walls, none on the wall it is set in. Its
// two halves each as a patch of their area (the exact integral over the rectangle cost every frame a
// few milliseconds). envSky its colour as the hour has it (none over the book: nothing changes there)
float paneLight(vec3 d, vec3 n, float area) {
  float r2 = dot(d, d);
  vec3 l = d * inversesqrt(r2);
  return area * max(0.0, dot(n, l)) * max(0.0, l.y) / (3.14159 * r2 + area);
}
vec3 skyLight(vec3 wp, vec3 n) {
  if (roomOff > 0.5 || roomOrg.w <= 0.0 || envSky.r + envSky.g + envSky.b < 0.004) return vec3(0.0);
  vec3 p = (wp - roomOrg.xyz) * roomOrg.w, nn = normalize(n);
  // (its arch taken for the rectangle of as much glass)
  float w = 0.5 * (winRect.y - winRect.x), top = winRect.w - 0.2146 * w, area = w * (top - winRect.z);
  // (the glass is at the back of the reveal, 185 mm into the wall)
  vec3 mid = vec3(winRect.x + 0.5 * w, winY + 185.0, 0.5 * (winRect.z + top)) - p;
  return envSky * (1.45 * (paneLight(mid, nn, area) + paneLight(mid + vec3(w, 0.0, 0.0), nn, area)));
}
// what the room throws back: warm from the floor and desk onto what looks down, less of anything
// high up toward the ceiling (both gone over the book)
float roomHigh(vec3 wp) {
  if (roomOff > 0.5 || roomOrg.w <= 0.0) return 1.0;
  return 1.0 - 0.16 * smoothstep(700.0, 1900.0, (wp.z - roomOrg.z) * roomOrg.w);
}
vec3 floorBounce(vec3 n) {
  if (roomOff > 0.5) return vec3(0.0);
  return vec3(0.12, 0.075, 0.042) * max(0.0, -n.z) * studyTint;
}
// the lamp's pool thrown back up off the desk: a soft warm fill about it, on the wall behind and
// what stands near (lamp.js's coordinates: y down the other way)
vec3 lampFill(vec3 wp, vec3 n) {
  if (lampS.w < 0.5 || roomOff > 0.5 || roomOrg.w <= 0.0) return vec3(0.0);
  vec3 d = vec3(lampS.x, -lampS.y, roomOrg.z) - wp;                    // (toward the pool, world)
  float r = length(d) * roomOrg.w / 620.0;
  float w = clamp(dot(normalize(n), normalize(d)) * 0.55 + 0.45, 0.0, 1.0);
  return lampTint * (0.2 * w / (1.0 + r * r * r));
}
// Direct astronomical sunlight patch projected through the unobstructed front plate-glass window (§7.5)
// (mm outside the window's upright edges and the round arch on them, under 0 within)
float archOut(vec4 r, vec2 p) {
  float R = 0.5 * (r.y - r.x), x = p.x - 0.5 * (r.x + r.y), z = max(0.0, p.y - (r.w - R));
  return length(vec2(x, z)) - R;
}
vec3 sunLight(vec3 wp, vec3 n) {
  if (sunDir.w < 0.004 || roomOff > 0.5 || roomOrg.w <= 0.0) return vec3(0.0);
  vec3 p = (wp - roomOrg.xyz) * roomOrg.w;
  if (p.y > winY - 2.0) return vec3(0.0);
  float denom = max(-sunDir.y, 0.04);
  float t = (winY - p.y) / denom;
  if (t <= 0.0) return vec3(0.0);
  float wx = p.x - sunDir.x * t;
  float wz = p.z - sunDir.z * t;
  float pen = 18.0 + t * 0.028;
  // Early-out before normalize/sqrt for the ~85% of pixels outside the sunlit window projection
  if (wx < winRect.x - pen || wx > winRect.y + pen || wz < winRect.z - pen || wz > winRect.w + pen) return vec3(0.0);
  float inX = 1.0 - smoothstep(-pen, pen, archOut(winRect, vec2(wx, wz)));
  float inZ = smoothstep(winRect.z - pen, winRect.z + pen, wz);
  float facing = sqrt(max(dot(normalize(n), -sunDir.xyz), 0.0));
  return sunCol * (sunDir.w * inX * inZ * facing * 1.25);
}
// Warm breathing glow from the movable brass chamberstick candle on the desk (§7.5)
vec3 deskCandleLight(vec3 wp, vec3 n) {
  if (candlePos.w < 0.004 || roomOff > 0.5 || roomOrg.w <= 0.0) return vec3(0.0);
  vec3 p = (wp - roomOrg.xyz) * roomOrg.w;
  vec3 d = candlePos.xyz - p;
  float r = length(d) / 390.0;
  float ndl = clamp(dot(normalize(n), normalize(d)) * 0.68 + 0.32, 0.0, 1.0);
  return vec3(1.26, 0.72, 0.30) * (candlePos.w * ndl / (1.0 + r * r * 1.95));
}
// Warm candlelight from the two wall sconces flanking the front window, illuminating Karl I & Empress Zita portraits (ISSUE-09)
vec3 sconceLight(vec3 wp, vec3 n) {
  if (studyNight.x < 0.004 || roomOff > 0.5 || roomOrg.w <= 0.0) return vec3(0.0);
  vec3 p = (wp - roomOrg.xyz) * roomOrg.w;
  vec3 nn = normalize(n);
  vec3 acc = vec3(0.0);
  // (each flame lights only what is near it: beyond ~2 m its share is a few percent, cut off smoothly
  // so the far wall, floor and bookcase pay nothing for it)
  vec3 sp0 = vec3(-796.0, winY - 66.0, 742.0), sp1 = vec3(796.0, winY - 66.0, 742.0);
  vec3 d0 = sp0 - p, d1 = sp1 - p;
  float q0 = dot(d0, d0), q1 = dot(d1, d1);
  if (q0 < 4.4e6) {
    float r = sqrt(q0) / 540.0, fade = 1.0 - smoothstep(1.4e6, 4.4e6, q0);
    acc += vec3(1.58, 0.96, 0.48) * (clamp(dot(nn, normalize(d0)) * 0.58 + 0.42, 0.0, 1.0) / (1.0 + r * r * 1.32)) * fade;
  }
  if (q1 < 4.4e6) {
    float r = sqrt(q1) / 540.0, fade = 1.0 - smoothstep(1.4e6, 4.4e6, q1);
    acc += vec3(1.58, 0.96, 0.48) * (clamp(dot(nn, normalize(d1)) * 0.58 + 0.42, 0.0, 1.0) / (1.0 + r * r * 1.32)) * fade;
  }
  return acc * studyNight.x;
}
// The brass picture lamps under the bookcase's cornice, at dusk and by night: bright on the upper
// shelves and falling away toward the floor, as lamps up there do (ISSUE-09)
vec3 shelfLight(vec3 wp, vec3 n) {
  if (studyNight.y < 0.004 || roomOff > 0.5 || roomOrg.w <= 0.0) return vec3(0.0);
  vec3 p = (wp - roomOrg.xyz) * roomOrg.w;
  float bx = studyNight.w;
  float nearCase = smoothstep(bx - 880.0, bx - 220.0, p.x);
  if (nearCase < 0.004) return vec3(0.0);
  vec3 nn = normalize(n);
  float dz = max(0.0, 1560.0 - p.z) / 520.0;
  float down = clamp(dot(nn, normalize(vec3(-0.62, 0.0, 0.78))) * 0.50 + 0.50, 0.0, 1.0);
  float wash = nearCase * down * (0.10 + 0.90 / (1.0 + dz * dz));
  return vec3(1.02, 0.78, 0.52) * (studyNight.y * wash);
}
// Subtle architectural room-corner ambient occlusion approximating baked GI contact darkening (§7.4)
// Uses fast quadratic falloff (zero exp() per pixel across 5.7M Retina pixels!)
float roomCornerAO(vec3 wp) {
  if (roomOff > 0.5 || roomOrg.w <= 0.0) return 1.0;
  vec3 p = (wp - roomOrg.xyz) * roomOrg.w;
  float dSide = min(abs(p.x + 1420.0), abs(p.x - 1560.0));
  float dFront = abs(p.y - winY);
  float dFloor = abs(p.z + 750.0), dCeil = abs(p.z - 1920.0);
  float sSide = max(0.0, 1.0 - dSide / 480.0); sSide *= sSide;
  float sFront = max(0.0, 1.0 - dFront / 480.0); sFront *= sFront;
  float sFloor = max(0.0, 1.0 - dFloor / 310.0); sFloor *= sFloor;
  float sCeil = max(0.0, 1.0 - dCeil / 480.0); sCeil *= sCeil;
  float wallCorner = sSide * sFront;
  float floorJoint = sFloor * min(1.0, sFront + sSide);
  return clamp(1.0 - 0.26 * wallCorner - 0.16 * floorJoint - 0.14 * sCeil * 0.45, 0.68, 1.0);
}
// Gentle ACES filmic highlight rolloff (identity with the room's light off)
vec3 studyTone(vec3 c) {
  vec3 x = max(c, vec3(0.0));
  vec3 aces = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  // (straight up to 0.7, then let down softly: cut off at 1, the evening sun on the wall's painting was a flat yellowish white)
  vec3 soft = mix(c, 1.0 - 0.3 * exp(-(x - 0.7) / 0.3), step(0.7, c));
  return mix(mix(soft, aces, 0.42), min(c, vec3(1.0)), roomOff);
}
// the way to the eye from p (the one direction turned smoothly into the other as the camera goes over
// from looking square down to its own place: unmixed lengths, the far eye of perspective had it all
// but the last thousandth, and every glint jumped at the start of a move)
vec3 toEye(vec3 p) { return normalize(mix(normalize(camPos - p), vec3(0.0, 0.0, 1.0), camOrtho)); }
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
  // its turns together: else their glints flashed on and off as the head moved, ISSUE-07)
  vec3 tx = dFdx(n), ty = dFdy(n);
  rough = min(1.0, sqrt(rough * rough + min(0.40, 0.90 * (dot(tx, tx) + dot(ty, ty)))));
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
