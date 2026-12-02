// Page curl, the way turn.js / StPageFlip draw it: the page's corner is pulled along an arc
// across the spine; the fold is the perpendicular bisector of corner→pull point. The part of the
// page past the fold is clipped away, the part that folds over is mirrored across the fold as the
// back of the leaf, and gradients along the fold give it its shading: a shadow on the page where
// it bends, a sheen and shade on the back, and a soft shadow on the page beneath.
'use strict';

const PageCurl = (() => {
  const DUR = 820;

  // clip the convex polygon `poly` to the half-plane dot(X - M, n) <= 0 (keep = -1) or >= 0 (keep = 1)
  function clip(poly, M, n, keep) {
    const out = [], side = (p) => keep * ((p[0] - M[0]) * n[0] + (p[1] - M[1]) * n[1]);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
      if (sa >= 0) out.push(a);
      if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
    }
    return out;
  }
  const poly = (pts) => (pts.length < 3 ? 'polygon(0 0, 0 0, 0 0)' : `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`);

  // linear-gradient along n whose stops are distances (px) from the fold line, on an element w×h
  function grad(w, h, M, n, stops) {
    const a = Math.atan2(n[0], -n[1]) * 180 / Math.PI;
    const L = Math.abs(w * n[0]) + Math.abs(h * n[1]);
    const s0 = (M[0] - w / 2) * n[0] + (M[1] - h / 2) * n[1] + L / 2;
    return `linear-gradient(${a.toFixed(2)}deg, ${stops.map(([c, d]) => `${c} ${(s0 + d).toFixed(1)}px`).join(', ')})`;
  }

  const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

  // turn `leaf` (an element inside the absolutely placed `row`); dir > 0 forwards (right→left)
  function turn(row, leaf, dir, done) {
    const w = leaf.offsetWidth, h = leaf.offsetHeight, rect = [[0, 0], [w, 0], [w, h], [0, h]];
    const fwd = dir > 0;
    const C = fwd ? [w, h] : [0, h];            // the corner that is pulled
    const S = fwd ? [0, h] : [w, h];            // the spine at the bottom: the corner stays within w of it
    const lift = h * .32;

    const box = document.createElement('div');
    box.className = 'curl';
    Object.assign(box.style, { left: `${leaf.offsetLeft}px`, top: `${leaf.offsetTop}px`, width: `${w}px`, height: `${h}px` });
    const under = document.createElement('div'); under.className = 'curl-under';
    const shade = document.createElement('div'); shade.className = 'curl-shade';
    const back = document.createElement('div'); back.className = 'curl-back';
    box.append(under, shade, back);
    row.append(box);
    leaf.style.willChange = 'clip-path';
    // the back of the leaf is the same sheet seen from behind: its parchment, mirrored by the fold
    const parch = leaf.querySelector('.parch');
    if (parch) back.style.setProperty('--leaf-back', `url(${parch.toDataURL()}) 0 0 / 100% 100%, #e9d8b0`);

    const t0 = performance.now();
    function frame(now) {
      const t = Math.min(1, (now - t0) / DUR), e = ease(t);
      // pull point: across to the other side of the spine, lifted along an arc
      let P = [C[0] + (fwd ? -1 : 1) * 2 * w * e, h - lift * Math.sin(Math.PI * e) - 1e-3];
      const dx = P[0] - S[0], dy = P[1] - S[1], dl = Math.hypot(dx, dy);
      if (dl > w) P = [S[0] + dx * w / dl, S[1] + dy * w / dl];        // the leaf can't tear from the spine
      const M = [(C[0] + P[0]) / 2, (C[1] + P[1]) / 2];
      let n = [C[0] - P[0], C[1] - P[1]]; const nl = Math.hypot(n[0], n[1]) || 1; n = [n[0] / nl, n[1] / nl];

      const rest = clip(rect, M, n, -1), flap = clip(rect, M, n, 1);
      const k = Math.min(1, nl / (w * .5));                             // how far the fold has opened
      leaf.style.clipPath = poly(rest);
      // shadow on the page where it bends toward the fold
      shade.style.clipPath = poly(rest);
      shade.style.background = grad(w, h, M, n, [['rgba(30,18,6,0)', -50 * k - 1], ['rgba(30,18,6,.28)', -2], ['rgba(30,18,6,.4)', 0]]);
      // soft shadow cast on the page beneath, just past the fold
      under.style.clipPath = poly(flap);
      under.style.background = grad(w, h, M, n, [['rgba(0,0,0,.45)', 0], ['rgba(0,0,0,.12)', 18 + 30 * k], ['rgba(0,0,0,0)', 40 + 60 * k]]);
      // the back of the leaf: the flap mirrored across the fold
      const a = 1 - 2 * n[0] * n[0], b = -2 * n[0] * n[1], d = 1 - 2 * n[1] * n[1], m = 2 * (M[0] * n[0] + M[1] * n[1]);
      back.style.clipPath = poly(flap);
      back.style.transform = `matrix(${a},${b},${b},${d},${m * n[0]},${m * n[1]})`;
      back.style.background = grad(w, h, M, n, [['rgba(60,36,10,.30)', 0], ['rgba(255,248,230,.25)', 10 + 14 * k],
        ['rgba(255,248,230,0)', 40 + 60 * k], ['rgba(60,36,10,.12)', w * 1.2]]) + ', var(--leaf-back, #ecdcb6)';
      if (t < 1) requestAnimationFrame(frame);
      else { box.classList.add('end'); setTimeout(done, 160); }
    }
    requestAnimationFrame(frame);
  }

  return { turn };
})();
