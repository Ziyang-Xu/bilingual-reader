// The leaf that turns, as geometry only (docs/refactor-2026-12.md): no three.js, no DOM, so that it can be run, and tested, in node.
// book.js draws it — meshes, materials, textures, the light — and takes everything about WHERE the paper is from here.
//
// The leaf is a section across the spine (x out from the spine on the leaf's own side, z up), carried along the spine: a ruled
// surface, so it cannot stretch and cannot be anything but developable. Its segments keep their lengths (it is built from the hinge out by
// their angles), and each segment's angle goes from the one it has lying on the page it leaves (thA, the gutter's rise and all) to
// the one it will have lying on the page it comes to (thB) by how far over that part of the leaf has come (leafTurned). The fore-edge, in the
// hand, goes first: the leaf peels up from it and curls back towards the spine while the part by the spine still lies; then the whole of it
// goes up and over, the part by the spine leading now, the free edge held back by the air and coming down last. Its foot (the corner
// the hand takes) a little ahead of its head: the leaf twists as it goes over. All its angles between the two pages' own, so it rises from the
// gutter between the two stacks' walls and lies over them; at the end it is the new page exactly.
//
// A page's outline is a list of columns from the spine out: { xp (out from the spine, + along the page), z (the model's), d (how far across
// the page the picture is: 0 at the spine, 1 at the fore-edge), r: [the three components of the page's lit normal there] }.

// how long a leaf takes to go over (s); how far a leaf is lifted over the page under it (px: a leaf lying exactly on it and the page took
// the pixels by turns where the gutter curves)
export const LEAF_DUR = 0.95, LEAF_UP = 1.5;
// how many leaves of a jump are played, one after another (the rest of its pages go with them, in the stacks), and how far apart in time (s)
export const LEAF_MAX = 6, LEAF_STAG = 0.05;

// (a step that has no width — a === b — is a step at that point, not a divide by zero)
export const smq = (a, b, x) => { if (b === a) return x >= b ? 1 : 0; const q = Math.min(1, Math.max(0, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// how far over each part of a leaf has come: 0 lying where it was, 1 lying on the other side.
// u: the turn's own time, 0 to 1; r: how far out along the leaf, 0 at the spine, 1 at the fore-edge
export function leafTurned(u, r) {
  const root = smq(0.1, 0.88, u);
  // (the fore-edge ahead of the part by the spine as the hand lifts it, then behind it as the leaf comes down through the air)
  const d = u < 0.55 ? 0.42 * Math.sin(Math.PI * u / 0.55) : -0.25 * Math.sin(Math.PI * (u - 0.55) / 0.45);
  const tip = clamp01(root + d);
  return root + (tip - root) * r ** 1.4;
}

// value at `at` along the columns' `key`, linear between columns
export const lerpAt = (cols, key, at, val) => {
  if (at <= cols[0][key]) return cols[0][val];
  for (let i = 1; i < cols.length; i++) if (at <= cols[i][key]) {
    const a = cols[i - 1], c = cols[i], f = (at - a[key]) / ((c[key] - a[key]) || 1);
    return a[val] + (c[val] - a[val]) * f;
  }
  return cols[cols.length - 1][val];
};

// ---- the leaves of a jump
// (a card that cannot draw the leaves in time gets fewer of them: turnMs, the frame time of the last turn's middle, ms: a leaf over another
// is a frame dearer, and at a few frames a second a riffle is a stop, not a riffle)
export const leafCap = (turnMs = 0) => (turnMs > 100 ? 2 : turnMs > 60 ? 3 : LEAF_MAX);
// the plan of a turn of n pages: K leaves (one for a turn, up to the cap for a jump), each goes over in Dl, the one after it `stag` later,
// all of them in about the time a single leaf takes (D)
export function leafPlan(n, cap = LEAF_MAX) {
  const K = Math.max(1, Math.min(cap, Math.round(n) || 1));
  const stag = K > 1 ? LEAF_STAG : 0, Dl = LEAF_DUR - 0.03 * (K - 1), D = Dl + stag * (K - 1);
  return { K, stag, Dl, D };
}
// the sheet of the n turned that the leaf j of K is: the first the page read, the last the one before the page come to, the rest between them evenly
export const sheetOf = (j, K, n) => (K <= 1 ? 0 : Math.round(j * (n - 1) / (K - 1)));
// each leaf's own time, 0 to 1, at the turn's time t (s): eased (the hand takes it up gently, it goes over quickest, and it comes to rest); a test may hold
// the turn at `hold`, as far along as that part of all the leaves' time
export function leafU(t, j, plan, hold) {
  const { K, stag, Dl } = plan;
  if (typeof hold === 'number') return clamp01(hold * (1 + (K - 1) * stag / Dl) - j * stag / Dl);
  const q = clamp01((t - j * stag) / Dl);
  return q * q * (3 - 2 * q);
}
// the leaf's lift over the page it lies on: of leaves lying one on another, the one on top a little higher (on the stack they leave the first, on the one they come to the last)
export const leafLift = (u, j) => LEAF_UP + 0.12 * j * (2 * smq(0, 1, u) - 1);
// the page's print is drawn a little sharper than its mipmaps give, as it lies square to the eye; the leaf turned edge-on, its lines a few px apart,
// sharpened so they flickered as it moved, the column by the spine most: in the air it takes them as they come, at rest as the page
export const leafBias = (u) => -0.7 * Math.max(1 - smq(0, 0.12, u), smq(0.88, 1, u));

// ---- the section
// which of a page's columns the leaf is made of (nxc of them, as close as the page's own by the gutter: a coarser leaf, its chords under the page's
// curve there, let the page under it show through in a flicker): their indices in `cols`
export function pickColumns(cols, nxc = 120) {
  const pick = [0];
  for (let i = 1; i <= nxc; i++) {
    const want = (i / nxc) ** 1.35;
    let bi = -1, bd = 9;
    for (let k = pick[pick.length - 1] + 1; k < cols.length; k++) { const dd = Math.abs(cols[k].d - want); if (dd < bd) { bd = dd; bi = k; } }
    if (bi > 0 && bi > pick[pick.length - 1]) pick.push(bi);
  }
  if (pick[pick.length - 1] !== cols.length - 1) pick.push(cols.length - 1);
  return pick;
}
// The leaves of a jump are one leaf each, the same paper going over at its own time (LEAF_STAG after the one before): the first leaves a stack of the
// old height, the next each a few pages lower (its stack so much thinner for the leaves gone), the last the one the new spread has; each lands on a
// stack so much thicker than the one before it, the last on the new spread's page exactly. Their columns, one part of the way (f) from the old
// stack's to the new one's (the new one's heights in the old frame, dz higher)
//   cs0, csN: the stack the leaves leave, as it is and as it will be; ceO, ce: the one they come to, from the spine, as it is and as it will be
export function leafStacks(cs0, csN, ceO, ce, dz = 0) {
  // (two outlines of as many columns are drawn column by column; of different numbers, the one is read off at the other's columns, by where on the page they are)
  const between = (a, b, f) => {
    if (!a.length || !b.length) return a.length ? a : b;
    const same = a.length === b.length;
    return a.map((c, i) => {
      const bx = same ? b[i].xp : lerpAt(b, 'd', c.d, 'xp'), bz = same ? b[i].z : lerpAt(b, 'd', c.d, 'z');
      return { ...c, xp: c.xp + (bx - c.xp) * f, z: c.z + (bz + dz - c.z) * f };
    });
  };
  return {
    startOf: (f) => (f <= 0 ? cs0 : between(cs0, csN, f)),
    endOf: (f) => (f >= 1 ? ce.map((c) => ({ ...c, z: c.z + dz })) : between(ceO, ce, f)),
  };
}
// The section of a leaf from the two page outlines: cs, the columns it lies on (the page it leaves), cE, those it comes to; pick: which of cs's
// columns it is made of. { cols, cE, tx, tz (where each column will lie, by where on the page it is), Ls, LB (the lengths of its segments lying
// on the one and on the other), thA, thB (their angles), mid, tot (the whole length), rs (how far out each segment's middle is, 0 to 1) }
export function leafSection(pick, cs, cE) {
  const cols = pick.map((k) => cs[k]), nxs = cols.length - 1;
  const tx = cols.map((c) => -lerpAt(cE, 'd', c.d, 'xp')), tz = cols.map((c) => lerpAt(cE, 'd', c.d, 'z'));
  const Ls = [], LB = [], thA = [], thB = [], mid = [];
  let tot = 0;
  for (let i = 0; i < nxs; i++) {
    Ls.push(Math.hypot(cols[i + 1].xp - cols[i].xp, cols[i + 1].z - cols[i].z));
    thA.push(Math.atan2(cols[i + 1].z - cols[i].z, cols[i + 1].xp - cols[i].xp));
    let b = Math.atan2(tz[i + 1] - tz[i], tx[i + 1] - tx[i]); if (b < 0) b += 2 * Math.PI;
    thB.push(b); LB.push(Math.hypot(tx[i + 1] - tx[i], tz[i + 1] - tz[i]));
    mid.push(tot + Ls[i] / 2); tot += Ls[i];
  }
  return { cols, cE, tx, tz, Ls, LB, thA, thB, mid, tot, rs: mid.map((s) => (tot > 0 ? s / tot : 0)) };
}

// ---- the parallax pull toward the eye
// A leaf a px and a half up is seen from the side by the eye's own distance from the page's middle: the print a fraction of a px off where the page lying
// under had it at every glyph edge, at the turn's start and landing. So the leaf is taken in to the eye's foot as much as it stands up, to the same place
// in the picture, its depth the higher. eye: the eye in the model's frame ({x, y, z}), or null (the leaf is drawn where it is). Returns [x, y]
export function eyePull(eye, X, Y, Z, up) {
  if (!eye) return [X, Y];
  const d = eye.z - Z + up, f = d > 0 ? (eye.z - Z) / d : 1;
  return [eye.x + (X - eye.x) * f, eye.y + (Y - eye.y) * f];
}

// One leaf drawn at its u, into `out` (a Float32Array of (nxs + 1) x (ny + 1) points x, y, z, row by row from the head). j: the leaf's number
// in a jump (the foot of each row a little ahead of its head: sec is this leaf's section). o: { nxs, ny, side (+1 forwards, -1 back), rs, H (the page's
// height), eye }. Returns how far the page under it lifted it (px): it is never under the page it is over, the one it left or the one it comes to
export function paintLeaf(sec, u, j, out, o) {
  const { nxs, side, rs, H, eye } = o, { cols, cE, tx, tz, Ls, LB, thA, thB } = sec, ny = Math.max(1, o.ny | 0);
  const x0 = cols[0].xp, z0 = cols[0].z;
  // (the last of it the new page's own shape, exactly: the little the built leaf is off it — the page it comes to lies a stack's height
  // lower or higher, its spine a hair over — taken up at the end)
  const c = smq(0.8, 1, u) ** 2;
  const up = leafLift(u, j);
  let lift = 0;
  for (let jj = 0; jj <= ny; jj++) {
    // (the foot, the corner the hand has, a little ahead of the head: a leaf twists as it goes over)
    const uj = clamp01(u + 0.05 * (2 * jj / ny - 1) * Math.sin(Math.PI * u));
    let x = x0, z = z0;
    for (let i = 0; i <= nxs; i++) {
      if (i > 0) {
        // (each part as long, as it comes over, as the page it comes to has it there: a stack's gutter wall is as tall as the stack
        // is thick, so the leaf drawn on a thick stack is longer by the gutter than the same leaf drawn on a thin one)
        const m = leafTurned(uj, rs[i - 1]), th = thA[i - 1] + (thB[i - 1] - thA[i - 1]) * m, l = Ls[i - 1] + (LB[i - 1] - Ls[i - 1]) * m;
        x += l * Math.cos(th); z += l * Math.sin(th);
      }
      const px = x + (tx[i] - x) * c;
      let pz = z + (tz[i] - z) * c;
      // (never under the page it is over: the one it left, or the one it comes to)
      const fl = lerpAt(px >= 0 ? cols : cE, 'xp', Math.abs(px), 'z') + 0.2;
      if (u > 0 && u < 1 && pz < fl) { lift = Math.max(lift, fl - pz); pz = fl; }
      const p = (jj * (nxs + 1) + i) * 3, Z = pz + up, X = side * px, Y = -H * jj / ny;
      const [ex, ey] = eyePull(eye, X, Y, Z, up);
      out[p] = ex; out[p + 1] = ey; out[p + 2] = Z;
    }
  }
  return lift;
}

// How developable a mesh is, as drawn: at each inner vertex the angle defect (2 pi less the faces' angles about it, which is the surface's Gaussian
// curvature there times its area), as K W^2 (W: the leaf's width). Zero for a surface that bends one way at a time.
// st: { nx, ny, P (the points x, y, z), idx(i, j) (the index of the point) }
export function curvature(st) {
  const { nx, ny, P, idx } = st;
  const v = (i, j) => { const a = idx(i, j) * 3; return [P[a], P[a + 1], P[a + 2]]; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const ang = (a, b) => { const la = Math.hypot(...a), lb = Math.hypot(...b); return Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb || 1)))); };
  const area = (a, b) => { const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; return Math.hypot(...c) / 2; };
  let W = 0; for (let i = 0; i < nx; i++) W += Math.hypot(...sub(v(i + 1, 0), v(i, 0)));
  let kmax = 0;
  for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const c = v(i, j);
    // the eight neighbours round it, in order: the fan of eight triangles
    const ring = [v(i + 1, j), v(i + 1, j + 1), v(i, j + 1), v(i - 1, j + 1), v(i - 1, j), v(i - 1, j - 1), v(i, j - 1), v(i + 1, j - 1)].map((p) => sub(p, c));
    let sum = 0, ar = 0;
    for (let q = 0; q < 8; q++) { sum += ang(ring[q], ring[(q + 1) % 8]); ar += area(ring[q], ring[(q + 1) % 8]); }
    kmax = Math.max(kmax, Math.abs(2 * Math.PI - sum) / (ar / 3 || 1) * W * W);
  }
  return kmax;
}
