// Free desk object arrangement with desk-bounds clamping, book keepout, circle non-overlap
// collision resolution, localStorage persistence, and one-click reset (§7.8).
// Right-handed defaults: lamp front-left, watch upper-left, lens right-hand side, notes right of
// book, desk candle & crystal & conure specimen & Otto frame cleanly arranged on the back/sides.

const KEY = 'studyDeskLayout';

export function loadDeskLayout() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || '{}');
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

export function saveDeskLayout(map) {
  try { localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* private window */ }
}

export function clearDeskLayout() {
  try { localStorage.removeItem(KEY); } catch { /* private window */ }
}

// Pure deterministic collision resolver in study mm (X across, Y toward window):
// Keeps object `id` inside `bounds`, outside the central open-book velvet keepout zone, and
// non-overlapping with every other desk item `others` (each { id, X, Y, radius }).
const BOOK = { x0: -295, x1: 295, y0: -320, y1: 110 };   // (the open book and about it)

// The place nearest (x, y) for a thing standing on a foot reaching `foot`, clear of what lies there
// (rects [x0, y0, x1, y1]: the books on the desk) and of the open book; (x, y) itself if there is none
export function clearOf(x, y, foot, rects, bounds) {
  const taken = [...rects, [BOOK.x0, BOOK.y0, BOOK.x1, BOOK.y1]].map(([a, b, c, d]) => [a - foot, b - foot, c + foot, d + foot]);
  const free = (px, py) => taken.every(([a, b, c, d]) => px <= a || px >= c || py <= b || py >= d)
    && px >= bounds.x0 + foot && px <= bounds.x1 - foot && py >= bounds.y0 + foot && py <= bounds.y1 - foot;
  if (free(x, y)) return [x, y];
  const xs = [x, ...taken.flatMap((r) => [r[0], r[2]])], ys = [y, ...taken.flatMap((r) => [r[1], r[3]])];
  let best = [x, y], least = Infinity;
  for (const px of xs) {
    for (const py of ys) {
      const far = Math.hypot(px - x, py - y);
      if (far < least && free(px, py)) { best = [px, py]; least = far; }
    }
  }
  return best;
}

export function resolveDeskPos(id, wantX, wantY, radius, others, bounds, bookKeepout = BOOK) {
  const pad = Math.max(16, radius + 12);
  const clampB = (px, py) => [
    Math.max(bounds.x0 + pad, Math.min(bounds.x1 - pad, px)),
    Math.max(bounds.y0 + pad, Math.min(bounds.y1 - pad, py)),
  ];
  let [x, y] = clampB(wantX, wantY);

  for (let iter = 0; iter < 14; iter++) {
    // 1. Keep clear of the central open book reading area
    const bx0 = bookKeepout.x0 - radius, bx1 = bookKeepout.x1 + radius;
    const by0 = bookKeepout.y0 - radius, by1 = bookKeepout.y1 + radius;
    if (x > bx0 && x < bx1 && y > by0 && y < by1) {
      const dl = x - bx0, dr = bx1 - x, db = y - by0, dt = by1 - y;
      const m = Math.min(dl, dr, db, dt);
      if (m === dl) x = bx0;
      else if (m === dr) x = bx1;
      else if (m === dt) y = by1;
      else y = by0;
    }
    // 2. Push apart from every other desk object so nothing overlaps
    for (const o of others) {
      if (!o || o.id === id) continue;
      const dx = x - o.X, dy = y - o.Y;
      const minD = radius + (o.radius || 55) + 14;
      const d = Math.hypot(dx, dy);
      if (d < minD) {
        const nx = d > 1e-3 ? dx / d : (x >= 0 ? 1 : -1);
        const ny = d > 1e-3 ? dy / d : 0.2;
        x = o.X + nx * minD;
        y = o.Y + ny * minD;
      }
    }
    [x, y] = clampB(x, y);
  }
  return [Math.round(x), Math.round(y)];
}

// Apply saved positions from localStorage onto a shelf's deskThings map
export function applySavedDeskLayout(deskThings, bounds) {
  const saved = loadDeskLayout();
  const list = [...deskThings.values()];
  for (const rec of list) {
    const pos = saved[rec.id];
    if (Array.isArray(pos) && pos.length === 2 && Number.isFinite(pos[0]) && Number.isFinite(pos[1])) {
      const [x, y] = resolveDeskPos(rec.id, pos[0], pos[1], rec.radius, list, bounds);
      rec.setPos(x, y);
    }
  }
}

export function resetDeskLayout(deskThings) {
  clearDeskLayout();
  for (const rec of deskThings.values()) {
    rec.setPos(rec.defX, rec.defY);
  }
}

export function persistDeskLayout(deskThings) {
  const out = {};
  for (const rec of deskThings.values()) out[rec.id] = [Math.round(rec.X), Math.round(rec.Y)];
  saveDeskLayout(out);
}
