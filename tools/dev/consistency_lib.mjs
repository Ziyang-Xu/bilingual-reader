// The maths of tools/dev/consistency.mjs on a trace (book.js trace()), also run on traces kept in a
// directory: node tools/dev/consistency.mjs --reanalyse DIR (no browser)
export const W0 = 1440, H0 = 900;
// ---- the maths on a trace
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] ?? 0; };
const max0 = (a) => a.reduce((m, v) => Math.max(m, v), 0);
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
export function analyse(name, all, W = W0, H = H0) {
  // (frames drawn square to take the light for the reader's pages are replaced in the same task, never shown)
  const tr = all.filter((f) => !f.flatView), n = tr.length, o = { name, frames: n, lightFrames: all.length - n };
  if (n < 3) return { ...o, note: 'too few frames' };
  o.seconds = +((tr[n - 1].t - tr[0].t) / 1000).toFixed(2);
  // (the crystals' eye against the camera's own rays, every frame: there is no blend towards straight down any more, ISSUE-41 step 4)
  o.rayErr = +max0(tr.map((f) => f.rayErr)).toFixed(4);
  o.ortho1 = 0; o.ortho = 0; o.orthoAny = tr.filter((f) => f.camOrtho > 1e-3).length;   // (old traces only: the field is gone from new ones)
  const fk = tr.filter((f) => f.flatK > 1e-3);
  o.flatFrames = fk.length; o.flatMid = fk.filter((f) => f.flatK < 1 - 1e-3).length;
  // (the book's corners as drawn against the one camera's)
  let dev = 0, devMid = 0, domErr = 0, domN = 0, domAt = '', hitMax = 0;
  for (const f of tr) {
    for (const nm of ['R', 'L']) {
      const b = f.book?.[nm];
      if (!b) continue;
      const d = max0(b.flat.map((p, i) => dist(p, b.true[i])));
      dev = Math.max(dev, d); if (f.flatK > 1e-3 && f.flatK < 1 - 1e-3) devMid = Math.max(devMid, d);
      // (the true book: the model is what is seen, the reader's page over it invisible; its distance from the model is how well a click lands, hitMax, not a seam)
      if (b.dom && f.tb) {
        const xs = b.true.map((p) => p[0]), ys = b.true.map((p) => p[1]);
        hitMax = Math.max(hitMax, max0([Math.abs(Math.min(...xs) - b.dom[0]), Math.abs(Math.min(...ys) - b.dom[1]), Math.abs(Math.max(...xs) - b.dom[2]), Math.abs(Math.max(...ys) - b.dom[3])]));
      } else if (b.dom && f.st === 'handoff') {
        // (the page's corner nearest its first / last point: the book's two ends of its top against the rect's)
        const xs = b.flat.map((p) => p[0]), ys = b.flat.map((p) => p[1]);
        const e = max0([Math.abs(Math.min(...xs) - b.dom[0]), Math.abs(Math.min(...ys) - b.dom[1]), Math.abs(Math.max(...xs) - b.dom[2]), Math.abs(Math.max(...ys) - b.dom[3])]);
        domN++; if (e > domErr) { domErr = e; domAt = `${f.st} ${nm}`; }
      }
    }
  }
  o.bookFlatVsTrue = +dev.toFixed(2); o.bookFlatVsTrueMid = +devMid.toFixed(2);
  o.domN = domN; o.domMax = +domErr.toFixed(2); o.domAt = domAt; o.hitMax = +hitMax.toFixed(2);
  // (the camera's path as it is seen: where fixed points of the room land on the window, frame after frame; a
  // jump of the eye, the look or the lens is a jump of these. Speed per ms, the kink the largest change of
  // speed between neighbouring frames against the median speed and a fifth of the largest)
  const cx = W / 2, cy = -H / 2, pts = [];
  for (const dx of [-450, 0, 450]) for (const dy of [-280, 0, 280]) pts.push([cx + dx, cy + dy, -12], [cx + dx, cy + dy, 150]);
  const proj = (f, X) => {
    const m = (a, r, c) => a[c * 4 + r];
    const v = [0, 1, 2, 3].map((r) => m(f.V, r, 0) * X[0] + m(f.V, r, 1) * X[1] + m(f.V, r, 2) * X[2] + m(f.V, r, 3));
    const c = [0, 1, 3].map((r) => m(f.P, r, 0) * v[0] + m(f.P, r, 1) * v[1] + m(f.P, r, 2) * v[2] + m(f.P, r, 3) * v[3]);
    return c[2] > 1e-3 ? [(c[0] / c[2] + 1) / 2 * W, (1 - c[1] / c[2]) / 2 * H] : null;
  };
  const speeds = [], ks = [];
  // (two frames drawn within 4 ms of each other are one: their dt is noise)
  for (let i = 1, j = 0; i < n; i++) {
    const dt = tr[i].t - tr[j].t;
    if (dt < 4) continue;
    let m = 0, ok = 0;
    for (const X of pts) { const a = proj(tr[j], X), b = proj(tr[i], X); if (a && b) { m = Math.max(m, dist(a, b)); ok++; } }
    speeds.push(ok ? m / dt : 0); j = i;
  }
  const sm = med(speeds) + 0.2 * max0(speeds) + 1e-6;
  let kink = 0, at = 0;
  for (let i = 1; i < speeds.length; i++) { const k = Math.abs(speeds[i] - speeds[i - 1]) / sm; if (k > kink) { kink = k; at = i; } }
  o.speedMax = +max0(speeds).toFixed(3); o.speedMed = +med(speeds).toFixed(3); o.kink = +kink.toFixed(2); o.kinkAt = `${tr[at + 1]?.st ?? '-'} u ${(tr[at + 1]?.u ?? 0).toFixed(2)} k ${(tr[at + 1]?.k ?? 0).toFixed(2)}`;   // (approximate: the frame index of the speeds is thinned)
  const zs = tr.map((f) => f.D); o.D = [+Math.min(...zs).toFixed(0), +Math.max(...zs).toFixed(0)];
  return o;
}
