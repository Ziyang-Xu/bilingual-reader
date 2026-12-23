// Light baker for the study (s17 handoff: compiles, NEVER RUN yet; see scratchpad/s17/HANDOFF.md). clang++ -O3 -std=c++17 -pthread bake.cpp -o bake
//   bake <scene dir> [out dir] [--seed N] [--rays N] [--photons k] [--direct N] [--cell mm] [--axis N] [--threads N]
//   (--sky, --mono: the samples of the plain path tracer, which --probe and --test still use as the reference)
//   bake --test furnace | form
//   bake <scene dir> --probe x,y,z[;x,y,z...]     the probes at these points traced on their own (slices.mjs's reference for leaks)
// Reads web/assets/bake/scene.txt + scene.bin (export.mjs), BVH, photons onto the surfaces, probes on a grid,
// SH L1 written as (R0 = mean radiance, R1 = mean of radiance*direction), flood fill for valid probes,
// dilation for the others, room.bin (6 RGBA half textures) + room.json. See HANDOFF.md.
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

static const float PI = 3.14159265358979f;
struct V { float x, y, z; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static inline V operator/(V a, float s) { float k = 1.f / s; return {a.x * k, a.y * k, a.z * k}; }
static inline V& operator+=(V& a, V b) { a = a + b; return a; }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline float len(V a) { return std::sqrt(dot(a, a)); }
static inline V norm(V a) { return a / std::max(len(a), 1e-20f); }
static inline V vmin(V a, V b) { return {std::min(a.x, b.x), std::min(a.y, b.y), std::min(a.z, b.z)}; }
static inline V vmax(V a, V b) { return {std::max(a.x, b.x), std::max(a.y, b.y), std::max(a.z, b.z)}; }
static inline float lum(V a) { return 0.2126f * a.x + 0.7152f * a.y + 0.0722f * a.z; }

struct Rng {
  uint64_t s, inc;
  Rng(uint64_t seed = 1, uint64_t seq = 1) { s = 0; inc = (seq << 1) | 1; next_u(); s += seed; next_u(); }
  uint32_t next_u() { uint64_t o = s; s = o * 6364136223846793005ULL + inc; uint32_t x = (uint32_t)(((o >> 18u) ^ o) >> 27u), r = (uint32_t)(o >> 59u); return (x >> r) | (x << ((-r) & 31)); }
  float next() { return (next_u() >> 8) * (1.f / 16777216.f); }
};
static uint64_t mix64(uint64_t z) { z += 0x9e3779b97f4a7c15ULL; z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL; z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL; return z ^ (z >> 31); }

struct Tri { V a, e1, e2; };
struct Node { V lo; int l; V hi; int r; };         // r < 0: a leaf of -r triangles from l; else children l and r
struct Rect { float x0, x1, z0, z1, y; };          // the window's pane, facing -Y
struct Sphere { V c; float r; float w = 1; };   // (w: its strength, a wall candle 1)
struct Lamp { V c, a, b, n; float len, wid; };     // a rectangle aimed along n, one sided

struct Scene {
  std::vector<Tri> tris; std::vector<int> mesh; std::vector<uint8_t> fill; std::vector<V> alb; std::vector<Node> nodes;
  float bounds[6]; Rect win; std::vector<Sphere> flames; std::vector<Lamp> lamps; std::string key; int cases = 0; float sconceL = 0, lampL = 0;
};

struct BT { V lo, hi, c; int id; };
static int buildNode(Scene& S, std::vector<BT>& bt, int b, int e) {
  int idx = (int)S.nodes.size(); S.nodes.push_back({});
  V lo = {1e30f, 1e30f, 1e30f}, hi = {-1e30f, -1e30f, -1e30f}, clo = lo, chi = hi;
  for (int i = b; i < e; i++) { lo = vmin(lo, bt[i].lo); hi = vmax(hi, bt[i].hi); clo = vmin(clo, bt[i].c); chi = vmax(chi, bt[i].c); }
  S.nodes[idx].lo = lo; S.nodes[idx].hi = hi;
  int n = e - b;
  if (n <= 4) { S.nodes[idx].l = b; S.nodes[idx].r = -n; return idx; }
  const int NB = 16;
  float bestCost = 1e30f; int bestAxis = -1, bestBin = 0;
  V ext = chi - clo;
  for (int ax = 0; ax < 3; ax++) {
    float lo_ = (&clo.x)[ax], w = (&ext.x)[ax];
    if (w < 1e-6f) continue;
    V blo[NB], bhi[NB]; int cnt[NB];
    for (int k = 0; k < NB; k++) { blo[k] = {1e30f, 1e30f, 1e30f}; bhi[k] = {-1e30f, -1e30f, -1e30f}; cnt[k] = 0; }
    for (int i = b; i < e; i++) { int k = std::min(NB - 1, (int)(((&bt[i].c.x)[ax] - lo_) / w * NB)); cnt[k]++; blo[k] = vmin(blo[k], bt[i].lo); bhi[k] = vmax(bhi[k], bt[i].hi); }
    float la[NB], ra[NB]; int lc[NB], rc[NB];
    V al = {1e30f, 1e30f, 1e30f}, ah = {-1e30f, -1e30f, -1e30f}; int c = 0;
    auto area = [](V l, V h) { V d = h - l; return d.x < 0 ? 0.f : 2 * (d.x * d.y + d.y * d.z + d.z * d.x); };
    for (int k = 0; k < NB - 1; k++) { al = vmin(al, blo[k]); ah = vmax(ah, bhi[k]); c += cnt[k]; la[k] = area(al, ah); lc[k] = c; }
    al = {1e30f, 1e30f, 1e30f}; ah = {-1e30f, -1e30f, -1e30f}; c = 0;
    for (int k = NB - 1; k > 0; k--) { al = vmin(al, blo[k]); ah = vmax(ah, bhi[k]); c += cnt[k]; ra[k - 1] = area(al, ah); rc[k - 1] = c; }
    for (int k = 0; k < NB - 1; k++) { if (!lc[k] || !rc[k]) continue; float cost = la[k] * lc[k] + ra[k] * rc[k]; if (cost < bestCost) { bestCost = cost; bestAxis = ax; bestBin = k; } }
  }
  int mid;
  if (bestAxis < 0) mid = (b + e) / 2;
  else {
    float lo_ = (&clo.x)[bestAxis], w = (&ext.x)[bestAxis];
    auto it = std::partition(bt.begin() + b, bt.begin() + e, [&](const BT& t) { return std::min(NB - 1, (int)(((&t.c.x)[bestAxis] - lo_) / w * NB)) <= bestBin; });
    mid = (int)(it - bt.begin());
    if (mid == b || mid == e) { int ax = bestAxis; std::nth_element(bt.begin() + b, bt.begin() + (b + e) / 2, bt.begin() + e, [&](const BT& p, const BT& q) { return (&p.c.x)[ax] < (&q.c.x)[ax]; }); mid = (b + e) / 2; }
  }
  int l = buildNode(S, bt, b, mid), r = buildNode(S, bt, mid, e);
  S.nodes[idx].l = l; S.nodes[idx].r = r;
  return idx;
}
static void buildBVH(Scene& S, const std::vector<Tri>& in, const std::vector<int>& mesh, const std::vector<uint8_t>& fill) {
  std::vector<BT> bt(in.size());
  for (size_t i = 0; i < in.size(); i++) { V a = in[i].a, b = a + in[i].e1, c = a + in[i].e2; bt[i].lo = vmin(a, vmin(b, c)); bt[i].hi = vmax(a, vmax(b, c)); bt[i].c = (a + b + c) / 3.f; bt[i].id = (int)i; }
  S.nodes.clear(); S.nodes.reserve(in.size());
  buildNode(S, bt, 0, (int)bt.size());
  S.tris.resize(in.size()); S.mesh.resize(in.size()); S.fill.resize(in.size());
  for (size_t i = 0; i < in.size(); i++) { S.tris[i] = in[bt[i].id]; S.mesh[i] = mesh[bt[i].id]; S.fill[i] = fill[bt[i].id]; }
}

struct Hit { float t; int tri; };
static inline bool hitTri(const Tri& T, V o, V d, float tmin, float& t) {
  V p = cross(d, T.e2); float det = dot(T.e1, p);
  if (std::fabs(det) < 1e-14f) return false;
  float inv = 1.f / det; V s = o - T.a; float u = dot(s, p) * inv;
  if (u < 0.f || u > 1.f) return false;
  V q = cross(s, T.e1); float v = dot(d, q) * inv;
  if (v < 0.f || u + v > 1.f) return false;
  t = dot(T.e2, q) * inv;
  return t > tmin;
}
static inline bool boxHit(const Node& n, V o, V inv, float tmax, float& tnear) {
  float t0 = (n.lo.x - o.x) * inv.x, t1 = (n.hi.x - o.x) * inv.x;
  float tn = std::min(t0, t1), tf = std::max(t0, t1);
  t0 = (n.lo.y - o.y) * inv.y; t1 = (n.hi.y - o.y) * inv.y;
  tn = std::max(tn, std::min(t0, t1)); tf = std::min(tf, std::max(t0, t1));
  t0 = (n.lo.z - o.z) * inv.z; t1 = (n.hi.z - o.z) * inv.z;
  tn = std::max(tn, std::min(t0, t1)); tf = std::min(tf, std::max(t0, t1));
  tnear = tn;
  return tn <= tf * 1.0000004f && tf >= 0.f && tn < tmax;
}
static inline V invDir(V d) { return {1.f / (std::fabs(d.x) > 1e-20f ? d.x : 1e-20f), 1.f / (std::fabs(d.y) > 1e-20f ? d.y : 1e-20f), 1.f / (std::fabs(d.z) > 1e-20f ? d.z : 1e-20f)}; }
static bool closest(const Scene& S, V o, V d, float tmax, Hit& h) {
  if (S.nodes.empty()) return false;
  V inv = invDir(d); int st[64], sp = 0; st[sp++] = 0; bool any = false; h.t = tmax; h.tri = -1;
  while (sp) {
    const Node& n = S.nodes[st[--sp]]; float tn;
    if (!boxHit(n, o, inv, h.t, tn)) continue;
    if (n.r < 0) { for (int i = n.l; i < n.l - n.r; i++) { float t; if (hitTri(S.tris[i], o, d, 1e-4f, t) && t < h.t) { h.t = t; h.tri = i; any = true; } } }
    else {
      float ta, tb; bool ha = boxHit(S.nodes[n.l], o, inv, h.t, ta), hb = boxHit(S.nodes[n.r], o, inv, h.t, tb);
      if (ha && hb) { if (ta < tb) { st[sp++] = n.r; st[sp++] = n.l; } else { st[sp++] = n.l; st[sp++] = n.r; } }
      else if (ha) st[sp++] = n.l; else if (hb) st[sp++] = n.r;
    }
  }
  return any;
}
static bool occluded(const Scene& S, V o, V d, float tmax) {
  if (S.nodes.empty()) return false;
  V inv = invDir(d); int st[64], sp = 0; st[sp++] = 0;
  while (sp) {
    const Node& n = S.nodes[st[--sp]]; float tn;
    if (!boxHit(n, o, inv, tmax, tn)) continue;
    if (n.r < 0) { for (int i = n.l; i < n.l - n.r; i++) { float t; if (hitTri(S.tris[i], o, d, 1e-4f, t) && t < tmax) return true; } }
    else { st[sp++] = n.r; st[sp++] = n.l; }
  }
  return false;
}

static void frame(V n, V& t, V& b) { V a = std::fabs(n.x) > 0.9f ? V{0, 1, 0} : V{1, 0, 0}; t = norm(cross(n, a)); b = cross(n, t); }
static V cosineDir(Rng& r, V n) {
  float u1 = r.next(), u2 = r.next(), rr = std::sqrt(u1), ph = 2 * PI * u2; V t, b; frame(n, t, b);
  return norm(t * (rr * std::cos(ph)) + b * (rr * std::sin(ph)) + n * std::sqrt(std::max(0.f, 1 - u1)));
}
struct Rot { V r0, r1, r2; V ap(V v) const { return {dot(r0, v), dot(r1, v), dot(r2, v)}; } };
static Rot randomRot(Rng& r) {   // Shoemake's uniform quaternion
  float u1 = r.next(), u2 = r.next(), u3 = r.next();
  float a = std::sqrt(1 - u1) * std::sin(2 * PI * u2), b = std::sqrt(1 - u1) * std::cos(2 * PI * u2), c = std::sqrt(u1) * std::sin(2 * PI * u3), w = std::sqrt(u1) * std::cos(2 * PI * u3);
  float x = a, y = b, z = c;
  return {{1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)}, {2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)}, {2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)}};
}
// i-th of n directions over the sphere: a jittered spiral turned by rot (the probe's own)
static V sphereDir(int i, int n, float ph0, Rng& r, const Rot& rot) {
  float z = 1.f - 2.f * (i + r.next()) / n, rr = std::sqrt(std::max(0.f, 1 - z * z));
  float f = (i * 0.6180339887f + ph0) + (r.next() - 0.5f) * 0.5f / n * 6.f;
  float ph = 2 * PI * (f - std::floor(f));
  return rot.ap({rr * std::cos(ph), rr * std::sin(ph), z});
}

static const float EPS = 0.35f;
// irradiance at x (normal n facing the ray) from the pane, radiance 1: one sample
static float neeSky(const Scene& S, V x, V n, Rng& r) {
  const Rect& w = S.win;
  V q = {w.x0 + r.next() * (w.x1 - w.x0), w.y, w.z0 + r.next() * (w.z1 - w.z0)};
  V d = q - x; float d2 = dot(d, d), dist = std::sqrt(d2); V wi = d / dist;
  float cx = dot(n, wi), cl = wi.y;      // (the pane faces -Y: seen from the room, which is toward +Y)
  if (cx <= 0 || cl <= 0) return 0;
  if (occluded(S, x + n * EPS, wi, dist * 0.9999f - EPS)) return 0;
  return cx * cl * (w.x1 - w.x0) * (w.z1 - w.z0) / d2;
}
static float neeSconce(const Scene& S, V x, V n, Rng& r) {
  int N = (int)S.flames.size(); if (!N) return 0;
  float wt[64], sum = 0; N = std::min(N, 64);
  for (int i = 0; i < N; i++) { V d = S.flames[i].c - x; float d2 = dot(d, d); wt[i] = S.flames[i].w * std::max(dot(n, d) / std::sqrt(d2), 0.02f) / d2; sum += wt[i]; }
  float u = r.next() * sum; int k = 0; while (k < N - 1 && u > wt[k]) { u -= wt[k]; k++; }
  float pk = wt[k] / sum;
  const Sphere& sp = S.flames[k]; V d = sp.c - x; float D = len(d); if (D <= sp.r * 1.01f) return 0;
  V w = d / D; float sinA = sp.r / D, cosA = std::sqrt(1 - sinA * sinA);
  float u1 = r.next(), u2 = r.next(), cz = 1 - u1 * (1 - cosA), sz = std::sqrt(std::max(0.f, 1 - cz * cz)), ph = 2 * PI * u2; V t, b; frame(w, t, b);
  V wi = norm(t * (sz * std::cos(ph)) + b * (sz * std::sin(ph)) + w * cz);
  float cx = dot(n, wi); if (cx <= 0) return 0;
  float th = D * cz - std::sqrt(std::max(0.f, sp.r * sp.r - D * D * (1 - cz * cz)));
  if (occluded(S, x + n * EPS, wi, th * 0.999f - EPS)) return 0;
  return S.sconceL * sp.w * cx * (2 * PI * (1 - cosA)) / pk;
}
// what of a picture lamp's light leaves its hood along w: its reflector throws it forward and down and its ends are
// closed, so little goes out sideways along the tube (an open rectangle lit a glaring patch on the wall beside the first case)
static float clamp01(float x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
static float hood(const Lamp& l, V w) { float t = clamp01((std::fabs(dot(w, l.a)) - .35f) / .5f); return 1 - t * t * (3 - 2 * t); }
static float neeLamp(const Scene& S, V x, V n, Rng& r) {
  int N = (int)S.lamps.size(); if (!N) return 0;
  static thread_local float wt[256]; float sum = 0;
  for (int i = 0; i < N && i < 256; i++) {
    const Lamp& l = S.lamps[i]; V d = l.c - x; float d2 = dot(d, d), D = std::sqrt(d2);
    float cl = -dot(l.n, d) / D, cxx = dot(n, d) / D;
    wt[i] = (cl > 0 && cxx > -0.2f) ? l.len * l.wid * cl * std::max(cxx + 0.2f, 0.05f) / (d2 + 2500.f) : 0.f; sum += wt[i];
  }
  if (sum <= 0) return 0;
  float u = r.next() * sum; int k = 0; while (k < N - 1 && u > wt[k]) { u -= wt[k]; k++; }
  if (wt[k] <= 0) return 0;
  float pk = wt[k] / sum; const Lamp& l = S.lamps[k];
  V q = l.c + l.a * ((r.next() - 0.5f) * l.len) + l.b * ((r.next() - 0.5f) * l.wid);
  V d = q - x; float d2 = dot(d, d), D = std::sqrt(d2); V wi = d / D;
  float cx = dot(n, wi), cl = -dot(l.n, wi);
  if (cx <= 0 || cl <= 0) return 0;
  if (occluded(S, x + n * EPS, wi, D * 0.9999f - EPS)) return 0;
  return S.lampL * hood(l, wi) * cx * cl * l.len * l.wid / d2 / pk;
}

// (the same summed over the lamps, each by so many points along its tube as it counts there, one in each part of it: the wide soft edge of a
// hood's shadow on the wall beside it was a coarse sand of lit and unlit texels, a dozen points at random between nine lamps;
// with sixteen of its points the upper edge of that light still ran in waves)
static float lampsAt(const Scene& S, V x, V n, Rng& r) {
  int N = std::min((int)S.lamps.size(), 256); static thread_local float wt[256]; float sum = 0, E = 0;
  for (int i = 0; i < N; i++) {
    const Lamp& l = S.lamps[i]; V d = l.c - x; float d2 = dot(d, d), D = std::sqrt(d2), cl = -dot(l.n, d) / D + .3f, cx = dot(n, d) / D + .3f;
    wt[i] = cl > 0 && cx > 0 ? cl * cx / (d2 + 2500.f) : 0.f; sum += wt[i];
  }
  for (int i = 0; i < N; i++) if (wt[i] > 0) {
    const Lamp& l = S.lamps[i]; const int m = std::min(96, 1 + (int)(120 * wt[i] / sum)); float e = 0;
    for (int k = 0; k < m; k++) {
      V d = l.c + l.a * (((k + r.next()) / m - .5f) * l.len) + l.b * ((r.next() - .5f) * l.wid) - x; float d2 = dot(d, d), D = std::sqrt(d2); V wi = d / D;
      float cx = dot(n, wi), cl = -dot(l.n, wi);
      if (cx <= 0 || cl <= 0 || occluded(S, x + n * EPS, wi, D * .9999f - EPS)) continue;
      e += hood(l, wi) * cx * cl / d2;
    }
    E += e / m * l.len * l.wid;
  }
  return S.lampL * E;
}

struct SH { float r0 = 0; V r1 = {0, 0, 0}; };
struct ProbeOut { SH sky[3], sc, lamp, fill; };
static inline void faceForward(const Scene& S, int tri, V d, V& n) { n = norm(cross(S.tris[tri].e1, S.tris[tri].e2)); if (dot(n, d) > 0) n = n * -1.f; }
static const int MAXB = 16;
static V skyPath(const Scene& S, V p, V w, Rng& r) {
  V o = p, d = w, T = {1, 1, 1}, L = {0, 0, 0};
  for (int b = 0; b < MAXB; b++) {
    Hit h; if (!closest(S, o, d, 1e30f, h)) break;
    V x = o + d * h.t, n; faceForward(S, h.tri, d, n);
    V a = S.alb[S.mesh[h.tri]];
    float E = neeSky(S, x, n, r);
    L += T * a * (E / PI);
    T = T * a;
    if (b >= 3) { float q = std::min(0.95f, std::max(0.05f, std::max(T.x, std::max(T.y, T.z)))); if (r.next() > q) break; T = T / q; }
    d = cosineDir(r, n); o = x + n * EPS;
  }
  return L;
}
struct Mono { float sc = 0, lamp = 0, fill = 0; };
static Mono monoPath(const Scene& S, V p, V w, Rng& r, bool useSc, bool useLamp) {
  V o = p, d = w; float T = 1; Mono L;
  for (int b = 0; b < MAXB; b++) {
    Hit h; if (!closest(S, o, d, 1e30f, h)) break;
    V x = o + d * h.t, n; faceForward(S, h.tri, d, n);
    float a = lum(S.alb[S.mesh[h.tri]]);
    if (S.fill[h.tri]) L.fill += T;
    if (useSc) L.sc += T * a * neeSconce(S, x, n, r) / PI;
    if (useLamp) L.lamp += T * a * neeLamp(S, x, n, r) / PI;
    T *= a;
    if (b >= 3) { float q = std::min(0.95f, std::max(0.05f, T)); if (r.next() > q) break; T /= q; }
    d = cosineDir(r, n); o = x + n * EPS;
  }
  return L;
}

// ---------------------------------------------------------------- the surfaces' light, by photons
// The light each patch of surface receives, gathered once from millions of rays shot out of each source; a probe then
// only has to look about itself (its own rays take the patch's radiance where they land). Far quieter than following
// each probe's rays on to the lights: a candle's bright spot on the wall, or the window's bounce, is found by the
// photons every time. A patch: CELL mm square, one of six facings, one 6 mm slice of depth (so a wainscot and the
// wall behind it stay apart); its area from points scattered over the triangles, those under something lying on them left out.
static const float CELL = 30.f;
static const int NG = 6;   // sky r g b, sconces, lamps, fill
// (a candle's own wax and pan are millimetres from its flame: tiny and blinding, the noise of every probe near them;
// what is closer than 60 mm is taken as lit as from 60 mm, which the wall behind the candle, 66 mm off, is not)
static const float SC_CAP = 1e6f / (60.f * 60.f);
// (the same of a picture lamp's own hood and mount: the books and boards a lamp is there to light are farther off than this cuts: the top shelf moved 0.5 %)
static const float LAMP_CAP = 60.f;
struct Cache {
  std::unordered_map<uint64_t, int> at; std::vector<float> area, E;   // E: NG a patch, irradiance
  static uint64_t key(V p, V n) {
    float ax = std::fabs(n.x), ay = std::fabs(n.y), az = std::fabs(n.z); int d = ax >= ay && ax >= az ? 0 : (ay >= az ? 1 : 2);
    float c[3] = {p.x, p.y, p.z}, nn[3] = {n.x, n.y, n.z};
    uint64_t u = (uint64_t)(int)std::floor((c[(d + 1) % 3] + 10007.3f) / CELL), v = (uint64_t)(int)std::floor((c[(d + 2) % 3] + 10007.3f) / CELL), w = (uint64_t)(int)std::floor((c[d] + 10002.71f) / 6.f);
    return u | (v << 16) | (w << 32) | ((uint64_t)(2 * d + (nn[d] < 0)) << 56);
  }
  int find(V p, V n) const { auto it = at.find(key(p, n)); return it == at.end() ? -1 : it->second; }
};
static V triPoint(const Tri& t, float u, float v) { if (u + v > 1) { u = 1 - u; v = 1 - v; } return t.a + t.e1 * u + t.e2 * v; }
static void cacheAreas(const Scene& S, Cache& C) {
  Rng r(99, 5);
  for (size_t i = 0; i < S.tris.size(); i++) {
    const Tri& t = S.tris[i]; V cr = cross(t.e1, t.e2); float A = 0.5f * len(cr); if (A <= 0) continue; V n0 = norm(cr);
    int k = std::max(3, std::min(400000, (int)(A / 16.f)));
    float u = r.next(), v = r.next();
    for (int j = 0; j < k; j++) {
      u += 0.7548776662f; v += 0.5698402909f; u -= (int)u; v -= (int)v;
      V p = triPoint(t, u, v);
      for (int side = 0; side < 2; side++) {
        V n = side ? n0 * -1.f : n0;
        if (occluded(S, p + n * 0.05f, n, 3.f)) continue;   // covered
        auto ins = C.at.emplace(Cache::key(p, n), (int)C.area.size()); if (ins.second) C.area.push_back(0);
        C.area[ins.first->second] += A / k;
      }
    }
  }
}
struct PhotonCounts { long sky = 12000000, sc = 6000000, lamp = 6000000, fill = 16000000; };
static void shootPhotons(const Scene& S, Cache& C, const PhotonCounts& K, uint64_t seed, int threads) {
  size_t M = C.area.size(); C.E.assign(M * NG, 0.f);
  std::vector<std::atomic<float>> acc(M * NG); for (auto& a : acc) a.store(0, std::memory_order_relaxed);
  auto add = [&](size_t i, float v) { float o = acc[i].load(std::memory_order_relaxed); while (!acc[i].compare_exchange_weak(o, o + v, std::memory_order_relaxed)) {} };
  std::vector<int> ft; std::vector<float> cum; float fa = 0;
  for (size_t i = 0; i < S.tris.size(); i++) if (S.fill[i]) { fa += 0.5f * len(cross(S.tris[i].e1, S.tris[i].e2)); ft.push_back((int)i); cum.push_back(fa); }
  V mid = {(S.bounds[0] + S.bounds[3]) / 2, (S.bounds[1] + S.bounds[4]) / 2, (S.bounds[2] + S.bounds[5]) / 2};
  // kind 0 the pane (three colours at once), 1 the flames, 2 the lamps, 3 the fill
  long count[4] = {K.sky, S.flames.empty() ? 0 : K.sc, S.lamps.empty() ? 0 : K.lamp, ft.empty() ? 0 : K.fill};
  for (int kind = 0; kind < 4; kind++) {
    long N = count[kind]; if (!N) continue;
    std::atomic<long> next{0}; std::vector<std::thread> th;
    for (int tn = 0; tn < threads; tn++) th.emplace_back([&]() {
      for (;;) {
        long i0 = next.fetch_add(4096); if (i0 >= N) break;
        Rng r(mix64(seed * 0x51ed27ULL + (uint64_t)i0 + ((uint64_t)kind << 40)), mix64((uint64_t)i0 * 4 + kind) | 1);
        for (long i = i0; i < std::min(N, i0 + 4096); i++) {
          V o, d, P = {0, 0, 0};
          if (kind == 0) {
            const Rect& w = S.win; o = {w.x0 + r.next() * (w.x1 - w.x0), w.y, w.z0 + r.next() * (w.z1 - w.z0)}; d = cosineDir(r, {0, -1, 0});
            float f = PI * (w.x1 - w.x0) * (w.z1 - w.z0) / N; P = {f, f, f};
          } else if (kind == 1) {
            const Sphere& sp = S.flames[i % S.flames.size()]; float z = 1 - 2 * r.next(), q = std::sqrt(std::max(0.f, 1 - z * z)), ph = 2 * PI * r.next(); V n = {q * std::cos(ph), q * std::sin(ph), z};
            o = sp.c + n * sp.r; d = cosineDir(r, n); P.x = PI * S.sconceL * sp.w * 4 * PI * sp.r * sp.r * S.flames.size() / N;
          } else if (kind == 2) {
            const Lamp& l = S.lamps[i % S.lamps.size()]; o = l.c + l.a * ((r.next() - 0.5f) * l.len) + l.b * ((r.next() - 0.5f) * l.wid); d = cosineDir(r, l.n);
            P.x = PI * S.lampL * hood(l, d) * l.len * l.wid * S.lamps.size() / N;
          } else {
            size_t k = std::lower_bound(cum.begin(), cum.end(), r.next() * fa) - cum.begin(); if (k >= ft.size()) k = ft.size() - 1;
            const Tri& t = S.tris[ft[k]]; V n = norm(cross(t.e1, t.e2)); o = triPoint(t, r.next(), r.next()); if (dot(n, mid - o) < 0) n = n * -1.f;
            o = o + n * EPS; d = cosineDir(r, n); P.x = PI * fa / N;
          }
          for (int b = 0; b < MAXB; b++) {
            Hit h; if (!closest(S, o, d, 1e30f, h)) break;
            V x = o + d * h.t, n; faceForward(S, h.tri, d, n);
            int c = C.find(x, n);
            if (c >= 0) { if (kind == 0) { add((size_t)c * NG, P.x); add((size_t)c * NG + 1, P.y); add((size_t)c * NG + 2, P.z); } else add((size_t)c * NG + 2 + kind, P.x); }
            V a = S.alb[S.mesh[h.tri]];
            if (kind) { float al = lum(a); a = {al, al, al}; }
            float keep = std::min(0.95f, std::max(0.05f, std::max(a.x, std::max(a.y, a.z))));
            if (b >= 1) { if (r.next() > keep) break; P = P * a / keep; } else P = P * a;
            d = cosineDir(r, n); o = x + n * EPS;
          }
        }
      }
    });
    for (auto& t : th) t.join();
  }
  for (size_t m = 0; m < M; m++) for (int g = 0; g < NG; g++) C.E[m * NG + g] = acc[m * NG + g].load() / std::max(C.area[m], 100.f);
}

static float solidAngleTri(V a, V b, V c) {
  float la = len(a), lb = len(b), lc = len(c);
  float num = std::fabs(dot(a, cross(b, c))), den = la * lb * lc + dot(a, b) * lc + dot(a, c) * lb + dot(b, c) * la;
  return 2.f * std::atan2(num, den);
}
static void paneExact(const Rect& w, V p, float& omega, V& vec) {
  V c[4] = {{w.x0, w.y, w.z0}, {w.x1, w.y, w.z0}, {w.x1, w.y, w.z1}, {w.x0, w.y, w.z1}};
  V u[4]; for (int i = 0; i < 4; i++) u[i] = norm(c[i] - p);
  omega = solidAngleTri(c[0] - p, c[1] - p, c[2] - p) + solidAngleTri(c[0] - p, c[2] - p, c[3] - p);
  V s = {0, 0, 0};
  for (int i = 0; i < 4; i++) { V a = u[i], b = u[(i + 1) % 4]; V nn = cross(a, b); float l = len(nn); if (l < 1e-12f) continue; float beta = std::acos(std::max(-1.f, std::min(1.f, dot(a, b)))); s += (nn / l) * (0.5f * beta); }
  V cen = norm(V{(w.x0 + w.x1) / 2, w.y, (w.z0 + w.z1) / 2} - p);
  if (dot(s, cen) < 0) s = s * -1.f;
  vec = s;
}

struct Params { int sky = 512, mono = 768, direct = 576, rays = 4096; uint64_t seed = 1; const Cache* cache = nullptr; };
static ProbeOut traceProbe(const Scene& S, V p, const Params& P, uint64_t id, bool wantSky = true, bool wantMono = true) {
  ProbeOut o;
  Rng r(mix64(P.seed * 0x1234567ULL + id), mix64(id) | 1);
  Rot rot = randomRot(r); float ph0 = r.next(); const float inv4pi = 1.f / (4 * PI);
  if (wantSky) {
    const Rect& w = S.win; float A = (w.x1 - w.x0) * (w.z1 - w.z0);
    int g = std::max(2, (int)std::sqrt((float)P.direct)); float acc0 = 0; V acc1 = {0, 0, 0}; float jx = r.next(), jz = r.next();
    for (int i = 0; i < g; i++) for (int j = 0; j < g; j++) {
      V q = {w.x0 + (w.x1 - w.x0) * (i + (g > 8 ? r.next() : jx)) / g, w.y, w.z0 + (w.z1 - w.z0) * (j + (g > 8 ? r.next() : jz)) / g};
      V d = q - p; float d2 = dot(d, d), D = std::sqrt(d2); V wi = d / D; float cl = wi.y; if (cl <= 0) continue;
      if (occluded(S, p, wi, D * 0.9999f)) continue;
      float k = A * cl / d2 / (g * g) * inv4pi; acc0 += k; acc1 += wi * k;
    }
    V sum = {0, 0, 0}, sum1[3] = {{0, 0, 0}, {0, 0, 0}, {0, 0, 0}};
    for (int i = 0; i < P.sky && !P.cache; i++) { V w2 = sphereDir(i, P.sky, ph0, r, rot); V L = skyPath(S, p, w2, r); sum += L; sum1[0] += w2 * L.x; sum1[1] += w2 * L.y; sum1[2] += w2 * L.z; }
    float k = P.sky && !P.cache ? 1.f / P.sky : 0.f; float m[3] = {sum.x * k, sum.y * k, sum.z * k};
    for (int c = 0; c < 3; c++) { o.sky[c].r0 = acc0 + m[c]; o.sky[c].r1 = acc1 + sum1[c] * k; }
  }
  if (wantMono) {
    for (const Sphere& sp : S.flames) {
      V d = sp.c - p; float D = len(d); if (D <= sp.r * 1.01f) continue;
      V w = d / D; float sinA = sp.r / D, cosA = std::sqrt(1 - sinA * sinA), om = 2 * PI * (1 - cosA); V t, b; frame(w, t, b);
      const int N = 96; float a0 = 0; V a1 = {0, 0, 0};
      for (int i = 0; i < N; i++) {
        float u1 = (i + r.next()) / N, u2 = r.next(), cz = 1 - u1 * (1 - cosA), sz = std::sqrt(std::max(0.f, 1 - cz * cz)), ph = 2 * PI * (u2 + i * 0.618034f);
        V wi = norm(t * (sz * std::cos(ph)) + b * (sz * std::sin(ph)) + w * cz);
        float th = D * cz - std::sqrt(std::max(0.f, sp.r * sp.r - D * D * (1 - cz * cz)));
        if (occluded(S, p, wi, th * 0.999f - EPS)) continue;
        float k = S.sconceL * sp.w * om * inv4pi / N; a0 += k; a1 += wi * k;
      }
      o.sc.r0 += a0; o.sc.r1 += a1;
    }
    for (const Lamp& l : S.lamps) {
      const int g = 4; float A = l.len * l.wid;
      for (int i = 0; i < g; i++) for (int j = 0; j < 2 * g; j++) {
        V q = l.c + l.a * (((j + r.next()) / (2 * g) - 0.5f) * l.len) + l.b * (((i + r.next()) / g - 0.5f) * l.wid);
        V d = q - p; float d2 = dot(d, d), D = std::sqrt(d2); V wi = d / D; float cl = -dot(l.n, wi); if (cl <= 0) continue;
        if (occluded(S, p, wi, D * 0.9999f)) continue;
        float k = S.lampL * hood(l, wi) * A * cl / d2 / (2 * g * g) * inv4pi; o.lamp.r0 += k; o.lamp.r1 += wi * k;
      }
    }
    SH sum[3];
    for (int i = 0; i < P.mono && !P.cache; i++) {
      V w2 = sphereDir(i, P.mono, ph0, r, rot);
      Mono L = monoPath(S, p, w2, r, !S.flames.empty(), !S.lamps.empty());
      float v[3] = {L.sc, L.lamp, L.fill};
      for (int c = 0; c < 3; c++) { sum[c].r0 += v[c]; sum[c].r1 += w2 * v[c]; }
    }
    float k = P.mono && !P.cache ? 1.f / P.mono : 0.f;
    o.sc.r0 += sum[0].r0 * k; o.sc.r1 += sum[0].r1 * k; o.lamp.r0 += sum[1].r0 * k; o.lamp.r1 += sum[1].r1 * k; o.fill.r0 += sum[2].r0 * k; o.fill.r1 += sum[2].r1 * k;
  }
  if (P.cache) {   // what the surfaces about send it: rays all round, and more into cones about the bright patches (behind the
    // candles, under the picture lamps: small as seen from across the room), each ray weighted by how likely it was either way
    struct Cone { V w; float cosA, om; } cone[64]; int nc = 0; float sumOm = 0;
    auto toward = [&](V c, float R) { V d = c - p; float D = len(d); if (D <= R * 1.1f || nc >= 64) return; float ca = std::sqrt(1 - R * R / (D * D)); cone[nc] = {d / D, ca, 2 * PI * (1 - ca)}; sumOm += cone[nc].om; nc++; };
    for (const Sphere& sp : S.flames) toward(sp.c, 180);
    for (const Lamp& l : S.lamps) toward(l.c + l.n * 220, 280);
    const int Nu = P.rays, Nc = nc ? P.rays / 4 : 0;
    SH acc[NG];
    auto gather = [&](V w2) {
      Hit h; if (!closest(S, p, w2, 1e30f, h)) return;
      V x = p + w2 * h.t, n; faceForward(S, h.tri, w2, n);
      V a = S.alb[S.mesh[h.tri]]; float al = lum(a), v[NG] = {0, 0, 0, 0, 0, S.fill[h.tri] ? 1.f : 0.f};
      int c = P.cache->find(x, n);
      if (c >= 0) { const float* E = &P.cache->E[(size_t)c * NG]; float ag[NG] = {a.x, a.y, a.z, al, al, al}; for (int g = 0; g < NG; g++) v[g] += ag[g] * (g == 3 ? std::min(E[g], SC_CAP) : g == 4 ? std::min(E[g], LAMP_CAP) : E[g]) / PI; }
      int in = 0; for (int k = 0; k < nc; k++) if (dot(w2, cone[k].w) >= cone[k].cosA) in++;
      float wt = 1.f / (Nu * inv4pi + (Nc ? Nc * in / sumOm : 0.f)) * inv4pi;
      for (int g = 0; g < NG; g++) { acc[g].r0 += v[g] * wt; acc[g].r1 += w2 * (v[g] * wt); }
    };
    for (int i = 0; i < Nu; i++) gather(sphereDir(i, Nu, ph0, r, rot));
    float u = r.next();
    for (int i = 0; i < Nc; i++) {
      float x = (i + u) / Nc * sumOm; int k = 0; while (k < nc - 1 && x > cone[k].om) { x -= cone[k].om; k++; }
      float cz = 1 - std::min(1.f, x / cone[k].om) * (1 - cone[k].cosA), sz = std::sqrt(std::max(0.f, 1 - cz * cz)), ph = 2 * PI * (i * 0.6180339887f + r.next() * 0.1f); V t, b; frame(cone[k].w, t, b);
      gather(norm(t * (sz * std::cos(ph)) + b * (sz * std::sin(ph)) + cone[k].w * cz));
    }
    SH* to[NG] = {&o.sky[0], &o.sky[1], &o.sky[2], &o.sc, &o.lamp, &o.fill};
    for (int g = 0; g < NG; g++) { to[g]->r0 += acc[g].r0; to[g]->r1 += acc[g].r1; }
  }
  return o;
}

static bool loadScene(Scene& S, const std::string& dir) {
  std::ifstream f(dir + "/scene.txt"); if (!f) { fprintf(stderr, "no %s/scene.txt\n", dir.c_str()); return false; }
  std::vector<Tri> tris; std::vector<int> mesh; std::vector<uint8_t> fill;
  struct M { int first, count; V a; };
  std::vector<M> ms; int ntris = 0; std::string line;
  while (std::getline(f, line)) {
    std::istringstream is(line); std::string k; is >> k;
    if (k == "key") is >> S.key; else if (k == "cases") is >> S.cases;
    else if (k == "bounds") { for (int i = 0; i < 6; i++) is >> S.bounds[i]; }
    else if (k == "win") { is >> S.win.x0 >> S.win.x1 >> S.win.z0 >> S.win.z1 >> S.win.y; }
    else if (k == "flame") { Sphere s; is >> s.c.x >> s.c.y >> s.c.z >> s.r; if (!(is >> s.w)) s.w = 1; S.flames.push_back(s); }
    else if (k == "lamp") { Lamp l; is >> l.c.x >> l.c.y >> l.c.z >> l.a.x >> l.a.y >> l.a.z >> l.n.x >> l.n.y >> l.n.z >> l.len >> l.wid; l.a = norm(l.a); l.n = norm(l.n); l.b = norm(cross(l.n, l.a)); S.lamps.push_back(l); }
    else if (k == "tris") is >> ntris;
    else if (k == "m") { M m; std::string tag; is >> m.first >> m.count >> m.a.x >> m.a.y >> m.a.z >> tag; ms.push_back(m); }
  }
  std::ifstream bf(dir + "/scene.bin", std::ios::binary); if (!bf) { fprintf(stderr, "no scene.bin\n"); return false; }
  std::vector<float> fl((size_t)ntris * 9); bf.read((char*)fl.data(), fl.size() * 4);
  if ((size_t)bf.gcount() != fl.size() * 4) { fprintf(stderr, "scene.bin is short\n"); return false; }
  tris.resize(ntris); mesh.assign(ntris, 0); fill.assign(ntris, 0);
  for (int i = 0; i < ntris; i++) { const float* q = &fl[(size_t)i * 9]; V a = {q[0], q[1], q[2]}, b = {q[3], q[4], q[5]}, c = {q[6], q[7], q[8]}; tris[i] = {a, b - a, c - a}; }
  S.alb.resize(ms.size());
  for (size_t m = 0; m < ms.size(); m++) { S.alb[m] = ms[m].a; for (int i = ms[m].first; i < ms[m].first + ms[m].count; i++) mesh[i] = (int)m; }
  float zc = S.bounds[5], yb = S.bounds[1]; int nf = 0;   // ceiling and back wall: triangles lying wholly on their plane
  for (int i = 0; i < ntris; i++) {
    const Tri& t = tris[i]; V a = t.a, b = t.a + t.e1, c = t.a + t.e2;
    bool ceil = std::fabs(a.z - zc) < 0.6f && std::fabs(b.z - zc) < 0.6f && std::fabs(c.z - zc) < 0.6f;
    bool back = std::fabs(a.y - yb) < 0.6f && std::fabs(b.y - yb) < 0.6f && std::fabs(c.y - yb) < 0.6f && a.z > -700 && b.z > -700 && c.z > -700;
    if (ceil || back) { fill[i] = 1; nf++; }
  }
  fprintf(stderr, "scene: %d triangles, %zu meshes, %d fill triangles, %zu lamps, %zu flames, key %s\n", ntris, ms.size(), nf, S.lamps.size(), S.flames.size(), S.key.c_str());
  buildBVH(S, tris, mesh, fill);
  fprintf(stderr, "bvh: %zu nodes\n", S.nodes.size());
  return true;
}
static void setStrengths(Scene& S) {   // unit strength: irradiance 1 square on at 1 m from a flame or a lamp; the pane radiance 1
  float r = S.flames.empty() ? 10.f : S.flames[0].r;
  S.sconceL = 1e6f / (PI * r * r);
  S.lampL = S.lamps.empty() ? 0.f : 1e6f / (S.lamps[0].len * S.lamps[0].wid);
}

static int testFurnace(int threads) {   // closed box, albedo .5, walls emit 1: radiance 2 everywhere
  Scene S; std::vector<Tri> tris; std::vector<int> mesh; std::vector<uint8_t> fill;
  float h = 1000; V c[8]; for (int i = 0; i < 8; i++) c[i] = {(i & 1) ? h : -h, (i & 2) ? h : -h, (i & 4) ? h : -h};
  int f[6][4] = {{0, 1, 3, 2}, {4, 5, 7, 6}, {0, 1, 5, 4}, {2, 3, 7, 6}, {0, 2, 6, 4}, {1, 3, 7, 5}};
  for (auto& q : f) for (auto idx : {std::array<int, 3>{0, 1, 2}, std::array<int, 3>{0, 2, 3}}) { V a = c[q[idx[0]]], b = c[q[idx[1]]], d = c[q[idx[2]]]; tris.push_back({a, b - a, d - a}); mesh.push_back(0); fill.push_back(1); }
  S.alb = {{.5f, .5f, .5f}}; buildBVH(S, tris, mesh, fill);
  Params P; P.mono = 512; P.seed = 7;
  std::vector<V> pts; Rng r(3);
  for (int i = 0; i < 400; i++) pts.push_back({(r.next() - 0.5f) * 1900, (r.next() - 0.5f) * 1900, (r.next() - 0.5f) * 1900});
  std::vector<double> res(pts.size()); std::atomic<int> next{0}; std::vector<std::thread> th;
  for (int t = 0; t < threads; t++) th.emplace_back([&]() { for (int i; (i = next++) < (int)pts.size();) { ProbeOut o = traceProbe(S, pts[i], P, i, false, true); res[i] = o.fill.r0; } });
  for (auto& t : th) t.join();
  double mean = 0, mx = 0; for (double v : res) { mean += v; mx = std::max(mx, std::fabs(v - 2.0)); } mean /= res.size();
  double sd = 0; for (double v : res) sd += (v - mean) * (v - mean); sd = std::sqrt(sd / res.size());
  printf("furnace: %zu probes x %d rays: mean R0 = %.5f (exact 2), error %.3f %%, probe sd %.3f %%, worst %.3f %%\n", pts.size(), P.mono, mean, std::fabs(mean - 2.0) / 2.0 * 100, sd / 2.0 * 100, mx / 2.0 * 100);
  int bad = std::fabs(mean - 2.0) / 2.0 < 0.01 ? 0 : 1;
  {   // and by way of the photons (the bake's own way)
    Cache C; S.bounds[0] = S.bounds[1] = S.bounds[2] = -h; S.bounds[3] = S.bounds[4] = S.bounds[5] = h;
    cacheAreas(S, C); shootPhotons(S, C, PhotonCounts(), 7, threads); P.cache = &C; P.rays = 1536;
    mean = 0; mx = 0; for (size_t i = 0; i < pts.size(); i++) { double v = traceProbe(S, pts[i], P, i, false, true).fill.r0; mean += v; mx = std::max(mx, std::fabs(v - 2.0)); } mean /= pts.size();
    printf("furnace by photons: mean R0 = %.5f, error %.3f %%, worst %.3f %%\n", mean, std::fabs(mean - 2.0) / 2.0 * 100, mx / 2.0 * 100);
    if (std::fabs(mean - 2.0) / 2.0 >= 0.01) bad = 1;
  }
  return bad;
}
static int testForm(int) {   // the pane alone: probe R0, R1 and a surface's form factor against exact values
  Scene S; S.win = {-690, 690, 105, 1205, 1485};
  V pts[5] = {{0, 0, 300}, {400, -1500, 500}, {-600, 700, 800}, {900, -3000, 200}, {0, 1000, 100}};   // (the last below the sill line: all the pane above a flat surface's horizon, as the exact formula needs)
  V nrm[5] = {{0, 1, 0}, {0, 1, 0.2f}, {0.3f, 0.5f, 0.2f}, {0, 1, 1}, {0, 0, 1}};
  for (int i = 0; i < 5; i++) nrm[i] = norm(nrm[i]);
  double worst = 0;
  for (int i = 0; i < 5; i++) {
    Params P; P.sky = 0; P.mono = 0; P.direct = 256; P.seed = 5 + i;
    ProbeOut o = traceProbe(S, pts[i], P, i, true, false);
    float om; V vec; paneExact(S.win, pts[i], om, vec);
    float r0 = om / (4 * PI); V r1 = vec / (4 * PI);
    double e0 = std::fabs(o.sky[0].r0 - r0) / r0 * 100, e1 = len(o.sky[0].r1 - r1) / len(r1) * 100;
    Rng r(11 + i); double acc = 0; const int N = 2000000;
    for (int k = 0; k < N; k++) acc += neeSky(S, pts[i], nrm[i], r);
    double ff = acc / N / PI, ffx = dot(nrm[i], vec) / PI, e2 = std::fabs(ff - ffx) / ffx * 100;
    printf("form %d: R0 %.6f vs %.6f (%.3f %%), R1 err %.3f %%, form factor %.6f vs %.6f (%.3f %%)\n", i, o.sky[0].r0, r0, e0, e1, ff, ffx, e2);
    worst = std::max(worst, std::max(e0, std::max(e1, e2)));
  }
  printf("form: worst %.3f %%\n", worst);
  return worst < 1.0 ? 0 : 1;
}

static uint16_t toHalf(float v) { v = std::max(-65000.f, std::min(65000.f, v)); _Float16 h = (_Float16)v; uint16_t u; memcpy(&u, &h, 2); return u; }

// ---------------------------------------------------------------- the flats
// The probes are a hand apart: they know nothing of the shadow under a picture's frame, a candle's behind its bracket, the
// dark along a moulding. The room's great flats (the walls, the wainscot, floor and carpet, ceiling, window board) have the
// light that falls on them traced for itself, a texel each few mm, into one picture (flat.bin: four halves a texel, the
// irradiance/pi of the window's pane, the candles, the lamps, the fill), looked up by where a point is (irradiance.js).
struct Flat { const char* name; V o, u, v, n; float w, h, mm, deep; int W, H, X, Y; };   // o: its corner, u v: along it, n: into the room; deep: how far out of it its face may stand
static std::vector<Flat> flatsOf(const Scene& S, int& AW, int& AH) {
  const float *b = S.bounds, x0 = b[0], y0 = b[1], z0 = b[2], x1 = b[3], y1 = b[4], z1 = b[5], dado = 100;
  std::vector<Flat> F = {
    {"front", {x0, y1, dado}, {1, 0, 0}, {0, 0, 1}, {0, -1, 0}, x1 - x0, z1 - dado, 4.5f, 1.2f},
    {"left", {x0, y0, dado}, {0, 1, 0}, {0, 0, 1}, {1, 0, 0}, y1 - y0, z1 - dado, 6, 1.2f},
    {"frontDado", {x0, y1, z0}, {1, 0, 0}, {0, 0, 1}, {0, -1, 0}, x1 - x0, dado - z0, 4, 46},
    {"leftDado", {x0, y0, z0}, {0, 1, 0}, {0, 0, 1}, {1, 0, 0}, y1 - y0, dado - z0, 5, 46},
    {"floor", {x0, y0, z0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}, x1 - x0, y1 - y0, 7, 7},
    {"ceil", {x0, y0, z1}, {1, 0, 0}, {0, 1, 0}, {0, 0, -1}, x1 - x0, y1 - y0, 8, 1.2f},
    {"sill", {S.win.x0 - 60, y1 - 60, S.win.z0 - 12}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}, S.win.x1 - S.win.x0 + 120, S.win.y - y1 + 70, 3.5f, 20},
    {"caseBack", {x1, y0, 0}, {0, 1, 0}, {0, 0, 1}, {-1, 0, 0}, y1 - y0, 1620, 9, 12},   // (the bookcases' back boards: the light that comes in over the books)
  };
  AW = 1100; int x = 1, y = 1, row = 0;
  std::vector<int> ord(F.size()); for (size_t i = 0; i < F.size(); i++) { ord[i] = (int)i; F[i].W = (int)std::ceil(F[i].w / F[i].mm); F[i].H = (int)std::ceil(F[i].h / F[i].mm); AW = std::max(AW, F[i].W + 2); }
  std::sort(ord.begin(), ord.end(), [&](int a, int c) { return F[a].H > F[c].H; });
  for (int i : ord) { if (x + F[i].W + 1 > AW) { x = 1; y += row + 2; row = 0; } F[i].X = x; F[i].Y = y; x += F[i].W + 2; row = std::max(row, F[i].H); }
  AH = y + row + 1; return F;
}
static void traceFlats(const Scene& S, const Cache& C, const std::string& out, std::ostream& js, uint64_t seed, int threads) {
  int AW, AH; std::vector<Flat> F = flatsOf(S, AW, AH);
  std::vector<float> A((size_t)AW * AH * 4, 0.f), Q2 = A; std::vector<uint8_t> ok((size_t)AW * AH, 0);   // (Q2: how unsure each is, the variance of its mean)
  auto side = [&](const Flat& f, float a, float b, V& p, V& n, Rng&) {   // the face at (a, b) mm of the flat, false where there is none (or something lies on it)
    V q = f.o + f.u * a + f.v * b; Hit h; float top = f.deep + 1;
    if (!closest(S, q + f.n * top, f.n * -1.f, top + 1.5f, h)) return false;
    faceForward(S, h.tri, f.n * -1.f, n); p = q + f.n * (top - h.t);
    if (dot(n, f.n) < 0.12f) return false;
    return !occluded(S, p + n * 0.2f, n, 1.5f);
  };
  for (const Flat& f : F) {
    std::atomic<int> nx{0}; std::vector<std::thread> th;
    for (int t = 0; t < threads; t++) th.emplace_back([&]() { for (int j; (j = nx++) < f.H;) for (int i = 0; i < f.W; i++) {
      size_t id = (size_t)(f.Y + j) * AW + f.X + i; Rng r(mix64(seed * 77 + id), mix64(id ^ 0x5151) | 1);
      float s[4] = {0, 0, 0, 0}, sq[4] = {0, 0, 0, 0}; int got = 0; const int Q = 4;
      for (int q = 0; q < Q; q++) {                       // (four points of the texel: the edge of a shadow smooth)
        V p, n; if (!side(f, (i + ((q & 1) + r.next()) * .5f) * f.w / f.W, (j + ((q >> 1) + r.next()) * .5f) * f.h / f.H, p, n, r)) continue;
        got++; const float was[4] = {s[0], s[1], s[2], s[3]};
        const Rect& w = S.win; const float area = (w.x1 - w.x0) * (w.z1 - w.z0); const int g = 5; float a = 0;
        for (int k = 0; k < g * g; k++) {
          V d = V{w.x0 + (w.x1 - w.x0) * (k % g + r.next()) / g, w.y, w.z0 + (w.z1 - w.z0) * (k / g + r.next()) / g} - p; float d2 = dot(d, d), D = std::sqrt(d2); V wi = d / D; float cx = dot(n, wi);
          if (cx <= 0 || wi.y <= 0 || occluded(S, p + n * EPS, wi, D * .9999f - EPS)) continue;
          a += cx * wi.y / d2;
        }
        s[0] += a * area / (g * g) / PI;
        float c = 0; const int NS = 14; for (int k = 0; k < NS; k++) c += std::min(neeSconce(S, p, n, r), SC_CAP * 4);
        s[1] += c / NS / PI;
        s[2] += lampsAt(S, p, n, r) / PI;
        const int M = 72; V tt, bb; frame(n, tt, bb); float ph0 = r.next();
        for (int k = 0; k < M; k++) {
          float u1 = (k + r.next()) / M, ph = 2 * PI * (k * 0.6180339887f + ph0), rr = std::sqrt(u1); V d = norm(tt * (rr * std::cos(ph)) + bb * (rr * std::sin(ph)) + n * std::sqrt(std::max(0.f, 1 - u1)));
          Hit h; if (!closest(S, p + n * EPS, d, 1e30f, h)) continue;
          V x = p + n * EPS + d * h.t, m; faceForward(S, h.tri, d, m); float al = lum(S.alb[S.mesh[h.tri]]);
          if (S.fill[h.tri]) s[3] += 1.f / M;
          int c2 = C.find(x, m); if (c2 < 0) continue; const float* E = &C.E[(size_t)c2 * NG];
          s[0] += al * (E[0] * .2126f + E[1] * .7152f + E[2] * .0722f) / PI / M; s[1] += al * std::min(E[3], SC_CAP) / PI / M; s[2] += al * std::min(E[4], LAMP_CAP) / PI / M; s[3] += al * E[5] / PI / M;
        }
        for (int k = 0; k < 4; k++) { float d = s[k] - was[k]; sq[k] += d * d; }
      }
      if (got < 2) continue;
      ok[id] = 1; for (int k = 0; k < 4; k++) { float m = s[k] / got; A[id * 4 + k] = m; Q2[id * 4 + k] = std::max(0.f, sq[k] / got - m * m) / (got - 1); }
    } });
    for (auto& t : th) t.join();
  }
  // the sparks out first (a texel far brighter or darker than all about it: the filter after, which mixes like with like, would leave every one
  // of them standing), each held between the fourth highest and the fourth lowest of its neighbours: a moulding's line, a texel wide, has that
  // many of its own; then the grain (a trous, each light by itself, less across a shadow's edge), then what is covered filled from beside it
  for (const Flat& f : F) {
    std::vector<float> B;
    for (int pass = 0; pass < 3; pass++) { B = A;
      std::atomic<int> nx{0}; std::vector<std::thread> th;
      for (int t = 0; t < threads; t++) th.emplace_back([&]() { float near[24]; for (int j; (j = nx++) < f.H;) for (int i = 0; i < f.W; i++) {
        size_t id = (size_t)(f.Y + j) * AW + f.X + i; if (!ok[id]) continue;
        for (int k = 0; k < 4; k++) { int c = 0;
          for (int dj = -2; dj <= 2; dj++) for (int di = -2; di <= 2; di++) { int I = i + di, J = j + dj; if ((!di && !dj) || I < 0 || J < 0 || I >= f.W || J >= f.H) continue; size_t q = (size_t)(f.Y + J) * AW + f.X + I; if (ok[q]) near[c++] = B[q * 4 + k]; }
          if (c < 10) continue; std::sort(near, near + c); A[id * 4 + k] = std::min(std::max(B[id * 4 + k], near[3]), near[c - 4]); } } });
      for (auto& t : th) t.join(); }
    // (how unlike it another may be and still be mixed in: by its own brightness, and by how unsure the texels there are — by the first alone the
    // dim side of a wide soft shadow, all sand, kept every grain of it)
    std::vector<float> U = Q2;
    for (int j = 0; j < f.H; j++) for (int i = 0; i < f.W; i++) { size_t id = (size_t)(f.Y + j) * AW + f.X + i; if (!ok[id]) continue; float v[4] = {0, 0, 0, 0}; int c = 0;
      for (int dj = -3; dj <= 3; dj++) for (int di = -3; di <= 3; di++) { int I = i + di, J = j + dj; if (I < 0 || J < 0 || I >= f.W || J >= f.H) continue; size_t q = (size_t)(f.Y + J) * AW + f.X + I; if (!ok[q]) continue; c++; for (int k = 0; k < 4; k++) v[k] += Q2[q * 4 + k]; }
      for (int k = 0; k < 4; k++) U[id * 4 + k] = std::sqrt(v[k] / c); }
    for (int pass = 0; pass < 4; pass++) { B = A; int st = 1 << pass; const float tol = (pass == 0 ? .2f : pass == 1 ? .1f : pass == 2 ? .055f : .035f), unsure = (pass == 0 ? 2.2f : pass == 1 ? 1.2f : pass == 2 ? .6f : .3f);
      std::atomic<int> nx{0}; std::vector<std::thread> th;
      for (int t = 0; t < threads; t++) th.emplace_back([&]() { for (int j; (j = nx++) < f.H;) for (int i = 0; i < f.W; i++) {
        size_t id = (size_t)(f.Y + j) * AW + f.X + i; if (!ok[id]) continue;
        for (int k = 0; k < 4; k++) { float v = B[id * 4 + k], sd = std::max(tol * std::max(v, 1e-4f), unsure * U[id * 4 + k]), sum = 0, ws = 0;
          for (int dj = -2; dj <= 2; dj++) for (int di = -2; di <= 2; di++) { int I = i + di * st, J = j + dj * st; if (I < 0 || J < 0 || I >= f.W || J >= f.H) continue; size_t q = (size_t)(f.Y + J) * AW + f.X + I; if (!ok[q]) continue;
            static const float K[3] = {.375f, .25f, .0625f}; float d = (B[q * 4 + k] - v) / sd, w = K[std::abs(di)] * K[std::abs(dj)] * std::exp(-.5f * d * d); sum += w * B[q * 4 + k]; ws += w; }
          A[id * 4 + k] = sum / ws; } } });
      for (auto& t : th) t.join(); }
    for (int it = 0; it < 12; it++) { std::vector<uint8_t> was = ok; for (int j = -1; j <= f.H; j++) for (int i = -1; i <= f.W; i++) { size_t id = (size_t)(f.Y + j) * AW + f.X + i; if (was[id]) continue; float v[4] = {0, 0, 0, 0}; int c = 0;
      for (int dj = -1; dj <= 1; dj++) for (int di = -1; di <= 1; di++) { int I = i + di, J = j + dj; if (I < -1 || J < -1 || I > f.W || J > f.H) continue; size_t q = (size_t)(f.Y + J) * AW + f.X + I; if (!was[q]) continue; c++; for (int k = 0; k < 4; k++) v[k] += A[q * 4 + k]; }
      if (c) { ok[id] = 1; for (int k = 0; k < 4; k++) A[id * 4 + k] = v[k] / c; } } }
  }
  std::vector<uint16_t> half(A.size()); for (size_t i = 0; i < A.size(); i++) half[i] = toHalf(A[i]);
  { std::ofstream bf(out + "/flat.bin", std::ios::binary); bf.write((const char*)half.data(), half.size() * 2); }
  // (each: the picture's u, v = x + mm-along * k)
  js << "  \"flat\": {\"w\": " << AW << ", \"h\": " << AH << ", \"at\": {"; bool first = true;
  for (const Flat& f : F) { float a0 = dot(f.o, f.u), b0 = dot(f.o, f.v), ku = f.W / f.w / AW, kv = f.H / f.h / AH; js << (first ? "" : ", ") << "\"" << f.name << "\": [" << (float)f.X / AW - a0 * ku << ", " << (float)f.Y / AH - b0 * kv << ", " << ku << ", " << kv << "]"; first = false; }
  js << "}},\n";
}

int main(int argc, char** argv) {
  std::string scene, out, probes; Params P; float photonK = 1; int threads = (int)std::thread::hardware_concurrency(); float cellT = 60; int axisMax = 64; std::string test;
  for (int i = 1; i < argc; i++) {
    std::string a = argv[i]; auto nx = [&]() { return i + 1 < argc ? std::string(argv[++i]) : std::string("0"); };
    if (a == "--seed") P.seed = std::stoull(nx()); else if (a == "--sky") P.sky = std::stoi(nx()); else if (a == "--mono") P.mono = std::stoi(nx());
    else if (a == "--direct") P.direct = std::stoi(nx()); else if (a == "--rays") P.rays = std::stoi(nx()); else if (a == "--photons") photonK = std::stof(nx()); else if (a == "--cell") cellT = std::stof(nx()); else if (a == "--axis") axisMax = std::stoi(nx());
    else if (a == "--threads") threads = std::stoi(nx()); else if (a == "--test") test = nx(); else if (a == "--probe") probes = nx();
    else if (scene.empty()) scene = a; else out = a;
  }
  if (threads < 1) threads = 4;
  if (test == "furnace") return testFurnace(threads);
  if (test == "form") return testForm(threads);
  if (scene.empty()) { fprintf(stderr, "usage: bake <scene dir> [out dir] [--seed N] [--sky N] [--mono N] [--direct N] [--cell mm] [--axis N] [--threads N] | --test furnace|form\n"); return 2; }
  if (out.empty()) out = scene;
  auto t0 = std::chrono::steady_clock::now();
  Scene S; if (!loadScene(S, scene)) return 1;
  setStrengths(S);
  if (!probes.empty()) {   // one line a point: the six textures' (R0, R1x, R1y, R1z), sample counts eight times the bake's
    std::istringstream is(probes); std::string one; std::vector<V> pts;
    while (std::getline(is, one, ';')) { V p; if (sscanf(one.c_str(), "%f,%f,%f", &p.x, &p.y, &p.z) == 3) pts.push_back(p); }
    P.sky *= 8; P.mono *= 8; P.direct = 1024;
    std::vector<ProbeOut> r(pts.size()); std::atomic<size_t> nx{0}; std::vector<std::thread> th;
    for (int t = 0; t < threads; t++) th.emplace_back([&]() { for (size_t i; (i = nx++) < pts.size();) r[i] = traceProbe(S, pts[i], P, i); });
    for (auto& t : th) t.join();
    for (auto& o : r) { const SH* sh[6] = {&o.sky[0], &o.sky[1], &o.sky[2], &o.sc, &o.lamp, &o.fill}; for (int t = 0; t < 6; t++) printf("%g %g %g %g ", sh[t]->r0, sh[t]->r1.x, sh[t]->r1.y, sh[t]->r1.z); printf("\n"); }
    return 0;
  }
  float lo[3] = {S.bounds[0], S.bounds[1], S.bounds[2]}, hi[3] = {S.bounds[3], S.bounds[4], S.bounds[5]};
  hi[1] = std::max(hi[1], S.win.y + 1.f);   // the reveal too
  int n[3]; float cell[3];
  for (int k = 0; k < 3; k++) { n[k] = std::max(2, std::min(axisMax, (int)std::ceil((hi[k] - lo[k]) / cellT))); cell[k] = (hi[k] - lo[k]) / n[k]; }
  size_t N = (size_t)n[0] * n[1] * n[2];
  auto pos = [&](int x, int y, int z) { return V{lo[0] + (x + 0.5f) * cell[0], lo[1] + (y + 0.5f) * cell[1], lo[2] + (z + 0.5f) * cell[2]}; };
  auto at = [&](int x, int y, int z) { return (size_t)x + (size_t)n[0] * ((size_t)y + (size_t)n[1] * z); };
  fprintf(stderr, "grid %d x %d x %d = %zu probes, cell %.1f x %.1f x %.1f mm, %d threads\n", n[0], n[1], n[2], N, cell[0], cell[1], cell[2], threads);

  std::vector<uint8_t> valid(N, 0);   // free space: flood fill from a seed over the desk through segments nothing stands in
  {
    int sx = (int)((0 - lo[0]) / cell[0]), sy = (int)((0 - lo[1]) / cell[1]), sz = (int)((350 - lo[2]) / cell[2]);
    std::vector<int> q; q.push_back((int)at(sx, sy, sz)); valid[q[0]] = 1;
    for (size_t h = 0; h < q.size(); h++) {
      int id = q[h], x = id % n[0], y = (id / n[0]) % n[1], z = id / (n[0] * n[1]); V p = pos(x, y, z);
      for (int dz = -1; dz <= 1; dz++) for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
        if (!dx && !dy && !dz) continue;
        int X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= n[0] || Y >= n[1] || Z >= n[2]) continue;
        size_t j = at(X, Y, Z); if (valid[j]) continue;
        V pq = pos(X, Y, Z), d = pq - p; float D = len(d);
        if (!occluded(S, p, d / D, D * 0.999f)) { valid[j] = 1; q.push_back((int)j); }
      }
    }
    // Along the plain wall and under the ceiling, what is shut in behind or inside a thing (the clock's back, the chandelier's cup)
    // is no part of the room: nothing is seen by its light, but the plaster beside it took some of its dark, as soot. Shut in:
    // nine looks in ten stopped within 450 mm. Such a probe is filled from those about it like one inside a solid.
    size_t shut = 0;
    for (int z = 0; z < n[2]; z++) for (int y = 0; y < n[1]; y++) for (int x = 0; x < n[0] - 8; x++) {
      if ((x > 9 && z < n[2] - 2) || !valid[at(x, y, z)]) continue;
      int near = 0; for (int i = 0; i < 128; i++) { float u = 1 - (2 * i + 1) / 128.f, r = std::sqrt(1 - u * u), a = 2.399963f * i; near += occluded(S, pos(x, y, z), V{r * std::cos(a), r * std::sin(a), u}, 450.f); }
      if (near >= 115) { valid[at(x, y, z)] = 0; shut++; }
    }
    fprintf(stderr, "shut in: %zu\n", shut);
    size_t cnt = 0; for (auto v : valid) cnt += v;
    fprintf(stderr, "free probes: %zu of %zu (%.1f %%)\n", cnt, N, 100.0 * cnt / N);
  }
  Cache C; cacheAreas(S, C);
  PhotonCounts K; K.sky = (long)(K.sky * photonK); K.sc = (long)(K.sc * photonK); K.lamp = (long)(K.lamp * photonK); K.fill = (long)(K.fill * photonK);
  fprintf(stderr, "patches: %zu\n", C.area.size());
  shootPhotons(S, C, K, P.seed, threads); P.cache = &C;
  fprintf(stderr, "photons: %.1f s\n", std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count());
  std::vector<ProbeOut> res(N);
  std::vector<size_t> todo; for (size_t i = 0; i < N; i++) if (valid[i]) todo.push_back(i);
  std::atomic<size_t> next{0}, done{0}; std::vector<std::thread> th;
  for (int t = 0; t < threads; t++) th.emplace_back([&]() {
    for (;;) {
      size_t k0 = next.fetch_add(8); if (k0 >= todo.size()) break;
      for (size_t k = k0; k < std::min(todo.size(), k0 + 8); k++) { size_t id = todo[k]; int x = id % n[0], y = (id / n[0]) % n[1], z = (int)(id / ((size_t)n[0] * n[1])); res[id] = traceProbe(S, pos(x, y, z), P, id); done++; }
    }
  });
  while (done < todo.size()) { std::this_thread::sleep_for(std::chrono::milliseconds(2000)); double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); fprintf(stderr, "\r  %zu / %zu probes, %.0f s", (size_t)done, todo.size(), s); }
  for (auto& t : th) t.join();
  fprintf(stderr, "\n");

  std::vector<float> data((size_t)6 * N * 4, 0.f);
  auto put = [&](size_t id, const ProbeOut& o) {
    const SH* sh[6] = {&o.sky[0], &o.sky[1], &o.sky[2], &o.sc, &o.lamp, &o.fill};
    for (int t = 0; t < 6; t++) { float* d = &data[((size_t)t * N + id) * 4]; d[0] = sh[t]->r0; d[1] = sh[t]->r1.x; d[2] = sh[t]->r1.y; d[3] = sh[t]->r1.z; }
  };
  for (size_t i = 0; i < N; i++) if (valid[i]) put(i, res[i]);
  // The grain taken out: the rays leave 1 to 2 % of noise between one probe and the next, and on a plain wall that showed
  // as a faint plaid of blotches a hand wide. Each free probe is averaged with those about it that it sees, the less the more
  // they differ from it (the edge of a shadow, the pool under a lamp are kept). First the odd fireflies: a value far
  // over all but one of its neighbours is brought down to them.
  {
    std::vector<uint32_t> sees(N, 0);
    std::atomic<size_t> nx{0}; std::vector<std::thread> tv;
    for (int t = 0; t < threads; t++) tv.emplace_back([&]() { for (size_t k; (k = nx++) < todo.size();) {
      size_t i = todo[k]; int x = i % n[0], y = (i / n[0]) % n[1], z = (int)(i / ((size_t)n[0] * n[1])), b = 0; V p = pos(x, y, z);
      for (int dz = -1; dz <= 1; dz++) for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++, b++) {
        int X = x + dx, Y = y + dy, Z = z + dz; if ((!dx && !dy && !dz) || X < 0 || Y < 0 || Z < 0 || X >= n[0] || Y >= n[1] || Z >= n[2] || !valid[at(X, Y, Z)]) continue;
        V d = pos(X, Y, Z) - p; float D = len(d); if (!occluded(S, p, d / D, D * 0.999f)) sees[i] |= 1u << b;
      } } });
    for (auto& t : tv) t.join();
    auto about = [&](size_t i, auto f) { int b = 0; for (int dz = -1; dz <= 1; dz++) for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++, b++)
      if (sees[i] >> b & 1) f((size_t)((long)i + dx + (long)n[0] * (dy + (long)n[1] * dz)), (dx != 0) + (dy != 0) + (dz != 0)); };
    size_t flies = 0; std::vector<float> was = data;
    for (int t = 0; t < 6; t++) for (size_t i : todo) {
      const float* A = &was[(size_t)t * N * 4]; float m1 = 0, m2 = 0; int c = 0;
      about(i, [&](size_t j, int) { float v = A[j * 4]; c++; if (v > m1) { m2 = m1; m1 = v; } else if (v > m2) m2 = v; });
      if (c < 4 || A[i * 4] <= m2 * 1.6f || A[i * 4] < 1e-5f) continue;
      float k = m2 * 1.6f / A[i * 4]; for (int q = 0; q < 4; q++) data[((size_t)t * N + i) * 4 + q] *= k; flies++;
    }
    const float tol[3] = {0.07f, 0.05f, 0.035f};
    for (int pass = 0; pass < 3; pass++) { was = data; for (int t = 0; t < 6; t++) for (size_t i : todo) {
      const float* A = &was[(size_t)t * N * 4]; const float* a = &A[i * 4]; float sum[4] = {a[0] * 4, a[1] * 4, a[2] * 4, a[3] * 4}, ws = 4;
      about(i, [&](size_t j, int m) { const float* b = &A[j * 4]; float d2 = 0; for (int q = 0; q < 4; q++) d2 += (b[q] - a[q]) * (b[q] - a[q]);
        float s = tol[pass] * std::max(a[0], 1e-6f), w = (m == 1 ? 2.f : m == 2 ? 1.f : 0.5f) * std::exp(-d2 / (2 * s * s)); for (int q = 0; q < 4; q++) sum[q] += b[q] * w; ws += w; });
      for (int q = 0; q < 4; q++) data[((size_t)t * N + i) * 4 + q] = sum[q] / ws;
    } }
    fprintf(stderr, "grain: %zu fireflies brought down, three passes\n", flies);
  }
  std::vector<uint8_t> have = valid;   // repeated dilation: the invalid from the valid about them (face neighbours count more)
  for (int it = 0; it < 64; it++) {
    std::vector<size_t> add; size_t missing = 0;
    for (size_t i = 0; i < N; i++) if (!have[i]) {
      missing++; int x = i % n[0], y = (i / n[0]) % n[1], z = (int)(i / ((size_t)n[0] * n[1])); int c = 0;
      for (int dz = -1; dz <= 1; dz++) for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
        int X = x + dx, Y = y + dy, Z = z + dz; if ((!dx && !dy && !dz) || X < 0 || Y < 0 || Z < 0 || X >= n[0] || Y >= n[1] || Z >= n[2]) continue;
        if (have[at(X, Y, Z)]) c++;
      }
      if (c) add.push_back(i);
    }
    if (!missing) break;
    if (add.empty()) { fprintf(stderr, "dilation: %zu probes unreachable, left dark\n", missing); break; }
    std::vector<std::vector<float>> vals(add.size());
    for (size_t a = 0; a < add.size(); a++) {
      size_t i = add[a]; int x = i % n[0], y = (i / n[0]) % n[1], z = (int)(i / ((size_t)n[0] * n[1])); std::vector<float> sum((size_t)24, 0.f); float wsum = 0;
      for (int dz = -1; dz <= 1; dz++) for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
        int X = x + dx, Y = y + dy, Z = z + dz; if ((!dx && !dy && !dz) || X < 0 || Y < 0 || Z < 0 || X >= n[0] || Y >= n[1] || Z >= n[2]) continue;
        size_t j = at(X, Y, Z); if (!have[j]) continue;
        int m = (dx != 0) + (dy != 0) + (dz != 0); float w = m == 1 ? 3.f : (m == 2 ? 1.5f : 1.f);
        for (int t = 0; t < 6; t++) for (int k = 0; k < 4; k++) sum[t * 4 + k] += w * data[((size_t)t * N + j) * 4 + k];
        wsum += w;
      }
      for (auto& v : sum) v /= std::max(wsum, 1e-6f);
      vals[a] = sum;
    }
    for (size_t a = 0; a < add.size(); a++) { size_t i = add[a]; for (int t = 0; t < 6; t++) for (int k = 0; k < 4; k++) data[((size_t)t * N + i) * 4 + k] = vals[a][t * 4 + k]; have[i] = 1; }
  }
  system(("mkdir -p '" + out + "'").c_str());
  std::vector<uint16_t> half(data.size()); for (size_t i = 0; i < data.size(); i++) half[i] = toHalf(data[i]);
  { std::ofstream bf(out + "/room.bin", std::ios::binary); bf.write((const char*)half.data(), half.size() * 2); }
  double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
  {
    std::ofstream jf(out + "/room.json");
    jf.precision(9);
    jf << "{\n  \"key\": \"" << S.key << "\",\n";
    traceFlats(S, C, out, jf, P.seed, threads);
    fprintf(stderr, "flats: %.1f s\n", std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count() - secs);
    jf << "  \"cases\": " << S.cases << ",\n  \"n\": [" << n[0] << ", " << n[1] << ", " << n[2] << "],\n"
       << "  \"org\": [" << lo[0] << ", " << lo[1] << ", " << lo[2] << "],\n  \"cell\": [" << cell[0] << ", " << cell[1] << ", " << cell[2] << "],\n"
       << "  \"bounds\": [" << S.bounds[0] << ", " << S.bounds[1] << ", " << S.bounds[2] << ", " << S.bounds[3] << ", " << S.bounds[4] << ", " << S.bounds[5] << "],\n"
       << "  \"textures\": [\"sky.r\", \"sky.g\", \"sky.b\", \"sconces\", \"lamps\", \"fill\"],\n  \"scales\": [1, 1, 1, 1, 1, 1],\n"
       << "  \"win\": {\"x0\": " << S.win.x0 << ", \"x1\": " << S.win.x1 << ", \"z0\": " << S.win.z0 << ", \"z1\": " << S.win.z1 << ", \"y\": " << S.win.y << "},\n"
       << "  \"lights\": {\"sky\": \"pane radiance 1, white\", \"sconces\": \"2 wall candles and the chandelier's bulbs, spheres; irradiance 1 square on at 1 m\", \"lamps\": \"rectangles 250 x 30 mm aimed down and out; irradiance 1 square on at 1 m each\", \"fill\": \"ceiling and back wall radiance 1\"},\n"
       << "  \"flames\": [";
    for (size_t i = 0; i < S.flames.size(); i++) jf << (i ? ", " : "") << "[" << S.flames[i].c.x << ", " << S.flames[i].c.y << ", " << S.flames[i].c.z << "]";
    jf << "],\n  \"lampAt\": [";
    for (size_t i = 0; i < S.lamps.size(); i++) jf << (i ? ", " : "") << "[" << S.lamps[i].c.x << ", " << S.lamps[i].c.y << ", " << S.lamps[i].c.z << "]";
    jf << "],\n  \"bake\": {\"seed\": " << P.seed << ", \"direct\": " << P.direct << ", \"rays\": " << P.rays << ", \"photons\": " << photonK << ", \"seconds\": " << secs << ", \"threads\": " << threads << ", \"free\": " << todo.size() << "}\n}\n";
  }
  fprintf(stderr, "done: %.1f s, room.bin %.2f MB\n", secs, half.size() * 2 / 1048576.0);
  printf("bake %.1f s, %zu probes (%zu free), room.bin %.2f MB\n", secs, N, todo.size(), half.size() * 2 / 1048576.0);
  return 0;
}
