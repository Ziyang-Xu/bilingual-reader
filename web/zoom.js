'use strict';
// Pinch zoom, the page's own. The browser's pinch drew the window again in tiles at every new size,
// and they came in block by block, some blank for a frame. Here the reading surface (main, and the
// lamp's light over it) is scaled as it is, one picture, while the fingers move, and drawn sharp at
// its new size once they rest. The page is laid out as if unzoomed: whoever measures it asks here
// (Zoom.rect, Zoom.point).
window.Zoom = (() => {
  const MAX = 4, REST = 160;
  let s = 1, x = 0, y = 0;                  // main shown at: its corner + (x, y) + s · (the layout)
  let raw = 1, rest = 0, tween = 0, settle = null, going = null;
  let kept = false, drawnAt = 1, letGo = false;   // kept as one picture, drawn at drawnAt
  let badge = null;
  const $ = (id) => document.getElementById(id);
  const zoomed = () => s !== 1;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // main's box as laid out, in window px (offsets: no transform in them)
  const home = () => { const m = $('main'); return { x: m.offsetLeft, y: m.offsetTop, w: m.offsetWidth, h: m.offsetHeight }; };
  // an element's rect as laid out (as it would be unzoomed)
  function rect(el) {
    const r = el.getBoundingClientRect();
    if (!zoomed() || !$('main').contains(el)) return r;
    const h = home();
    return new DOMRect(h.x + (r.left - h.x - x) / s, h.y + (r.top - h.y - y) / s, r.width / s, r.height / s);
  }
  // a point of the window, on the unzoomed page
  function point(cx, cy) {
    if (!zoomed()) return [cx, cy];
    const h = home();
    return [h.x + (cx - h.x - x) / s, h.y + (cy - h.y - y) / s];
  }
  // where an element fixed to the window but kept inside main goes, for the window's (left, top):
  // zoomed, main holds it (a transformed box holds its fixed children), from its own corner
  function fixed(left, top) {
    if (!zoomed()) return [left, top];
    const h = home();
    return [left - h.x, top - h.y + $('main').scrollTop];
  }
  // a turn or a book's animation in hand: not now between zoomed and not (their canvases are placed
  // for one of them)
  const busy = () => (typeof S !== 'undefined' && S.turn.state !== 'idle') || !!window.BookAnim?.busy?.();

  // the desk drawn behind the pages (book.js), and the one last moved (it may since have gone to
  // the front: its transform is taken off it all the same)
  let desked = null;
  const desk = () => { desked = document.querySelector('.bk-scene.desk') || desked; return desked; };
  function apply() {
    const m = $('main'), h = home(), over = [$('lampBox'), $('roomLight'), $('roomShine'), $('starShade'), $('starLight'), desk()];
    if (!zoomed()) {
      for (const e of [m, ...over]) if (e) e.style.transform = e.style.transformOrigin = '';
    } else {
      m.style.transformOrigin = '0 0';
      m.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
      for (const e of over) if (e) {          // (fixed at the window's corner: the same map about main's)
        e.style.transformOrigin = '0 0';
        e.style.transform = `translate(${x + (1 - s) * h.x}px, ${y + (1 - s) * h.y}px) scale(${s})`;
      }
    }
    document.body.classList.toggle('zoomed', zoomed());
    showBadge();
  }
  // moving: kept as one picture; at rest: let go, and drawn afresh at this size
  function keep(on) {
    kept = on;
    for (const e of [$('main'), $('lampBox'), $('roomLight'), $('roomShine'), desk()]) if (e) e.style.willChange = on ? 'transform' : '';
  }
  function moving() {                              // (before the change: kept as drawn now)
    if (!kept && !letGo) { drawnAt = s; keep(true); }
    clearTimeout(rest);
    rest = setTimeout(rested, REST);
  }
  // after it: drawn much smaller than it is kept, it would want tiles of all that now shows at the
  // larger size, more than the browser has, and they came in late: let go for a frame, drawn afresh
  function moved() {
    if (!kept || s > drawnAt / 1.5) return;
    keep(false); letGo = true; drawnAt = s;
    requestAnimationFrame(() => requestAnimationFrame(() => { letGo = false; }));
  }
  function rested() {
    clearTimeout(rest); rest = 0;
    keep(false); drawnAt = s;
    document.dispatchEvent(new CustomEvent('zoomrest', { detail: s }));
  }
  function keepIn() {
    const h = home();
    x = clamp(x, h.w * (1 - s), 0); y = clamp(y, h.h * (1 - s), 0);
  }
  // zoom by f about the window's point (cx, cy)
  function pinch(f, cx, cy) {
    stopTween();
    const nraw = clamp(raw * f, 1, MAX), ns = nraw < 1.02 ? 1 : nraw;
    raw = nraw;
    if (ns === s) return;
    if ((ns === 1) !== (s === 1) && busy()) { raw = s; return; }
    moving();
    const h = home(), px = cx - h.x, py = cy - h.y;
    x = px - (px - x) * ns / s; y = py - (py - y) * ns / s; s = ns;
    keepIn(); apply(); moved();
  }
  // two fingers moved while zoomed: the page moves under the window; past its edge, it scrolls
  function pan(dx, dy, target) {
    stopTween();
    const ox = x, oy = y;
    moving();
    x += dx; y += dy; keepIn();
    const rx = dx - (x - ox), ry = dy - (y - oy);
    if (rx || ry) scroller(target)?.scrollBy(-rx / s, -ry / s);
    if (x !== ox || y !== oy) apply();
  }
  function scroller(el) {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    }
    return null;
  }
  function stopTween() {
    if (!tween) return;
    cancelAnimationFrame(tween); tween = 0; going = null; settle?.(); settle = null; raw = s;
  }
  // to another view (the whole page, or back where one was): at once, or in a quarter second
  function glide(to, smooth) {
    stopTween();
    const done = () => { s = to.s; x = to.x; y = to.y; raw = s; if (s === 1) x = y = 0; else keepIn(); apply(); rested(); };
    if (!smooth || busy() || matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return Promise.resolve(); }
    const s0 = s, x0 = x, y0 = y, t0 = performance.now(), D = 260;
    going = to;
    return new Promise((res) => {
      settle = res;
      const step = (now) => {
        const t = Math.min(1, (now - t0) / D), e = t * t * t * (10 + t * (6 * t - 15));
        if (t < 1) moving();
        // (about the one point the two views share: the scale evenly by its ratio, the shift with it)
        s = s0 * (to.s / s0) ** e;
        const k = Math.abs(to.s - s0) < 1e-6 ? e : (s - s0) / (to.s - s0);
        x = x0 + (to.x - x0) * k; y = y0 + (to.y - y0) * k;
        if (t < 1) { apply(); moved(); tween = requestAnimationFrame(step); return; }
        tween = 0; settle = null; going = null; done(); res();
      };
      tween = requestAnimationFrame(step);
    });
  }
  // back to the whole page; null if it was not zoomed
  const reset = (smooth) => (zoomed() || going ? glide({ s: 1, x: 0, y: 0 }, smooth) : null);
  // how it is zoomed now (or is going to be); null: the whole page
  const view = () => (going ? (going.s > 1 ? { ...going } : null) : zoomed() ? { s, x, y } : null);
  // back in as it was; top: at the head of the page
  const restore = (v, top) => glide({ s: v.s, x: v.x, y: top ? 0 : v.y }, true);
  function showBadge() {
    if (!badge) {
      if (!zoomed()) return;
      badge = document.createElement('button'); badge.id = 'zoomBadge'; badge.title = '回到整页（0 或 Esc）';
      badge.onclick = (e) => { e.stopPropagation(); reset(true); };
      document.body.append(badge);
    }
    badge.hidden = !zoomed();
    if (zoomed()) badge.textContent = `×${s.toFixed(s < 2 ? 2 : 1)}`;
  }

  // a trackpad's pinch comes as a wheel with ctrl (as ctrl with a mouse's wheel); two fingers moved,
  // a plain wheel. Over the open book a pinch takes up the reading glass (magnifier.js) unless set
  // to draw the whole page larger (版式, or with ⌥ held). at: the point in the window
  function squeeze(e, f, at) {
    if (document.body.classList.contains('shelf')) window.BookAnim?.shelfZoom?.(f, at.x, at.y);
    else if (window.Glass?.takes({ altKey: e.altKey, clientX: at.x, clientY: at.y }, f)) window.Glass.pinch(f, at.x, at.y);
    else if (!document.body.classList.contains('face')) pinch(f, at.x, at.y);
  }
  const here = (e) => ({ x: e.clientX, y: e.clientY });
  // unit: window px to one of the event's (in a frame shown small, its deltas count its own px)
  function wheel(e, at, target, unit = 1) {
    const k = (e.deltaMode ? 30 : 1) * unit;
    if (e.ctrlKey) {
      e.preventDefault();
      squeeze(e, Math.exp(-clamp(e.deltaY * k, -40, 40) / 100), at);
      return;
    }
    if (!zoomed() || !$('main').contains(target)) return;
    e.preventDefault();
    pan(-e.deltaX * k, -e.deltaY * k, target);
  }
  // (Safari's own pinch events: its zoom of the page stopped, ours by their scale)
  let gs = 1;
  function gestures(on, map) {
    on.addEventListener('gesturestart', (e) => { e.preventDefault(); gs = 1; }, { passive: false });
    on.addEventListener('gesturechange', (e) => { e.preventDefault(); squeeze(e, e.scale / gs, map(e)); gs = e.scale; }, { passive: false });
  }
  addEventListener('wheel', (e) => wheel(e, here(e), e.target), { passive: false, capture: true });
  gestures(window, here);
  // a frame of an EPUB page: what is done over it comes to its own document, not the window's (a
  // pinch over it was the browser's own zoom, drawn in tiles)
  function watch(fr) {
    const doc = fr.contentDocument;
    if (!doc) return;
    const map = (e) => {
      const b = fr.getBoundingClientRect(), z = b.width / (doc.defaultView?.innerWidth || b.width);
      return { x: b.left + e.clientX * z, y: b.top + e.clientY * z };
    };
    doc.addEventListener('wheel', (e) => wheel(e, map(e), fr, parseFloat(fr.style.zoom) || 1), { passive: false, capture: true });
    gestures(doc, map);
    doc.addEventListener('pointermove', (e) => { const at = map(e); window.Glass?.move(at.x, at.y, e.target); }, { passive: true });
    window.Glass?.frameDoc(doc);
  }
  // the window or the page's layout changed: laid out anew, unzoomed (before anyone measures it)
  addEventListener('resize', () => reset(false));
  const LAYOUT = ['drawer-open', 'shelf', 'book', 'deck', 'mode-list', 'spread', 'layout-tb', 'fit-width', 'bar-pinned', 'lamp-adjust'];
  const layout = () => LAYOUT.filter((c) => document.body.classList.contains(c)).join(' ');
  let was = null;
  new MutationObserver(() => { const now = layout(); if (was !== null && now !== was) reset(false); was = now; })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  was = layout();

  // a page laid out while zoomed would keep, as a layer of its own, the size it was first drawn at,
  // and drawn smaller later want more picture than the browser has (blank blocks): laid out anew,
  // the whole page shows (a page turned while zoomed draws back first and in again after, app.js)
  const rowObs = new MutationObserver((list) => {
    if (zoomed() && list.some((m) => [...m.addedNodes].some((n) => n.classList?.contains('row')))) reset(false);
  });
  for (const box of [$('pagebox'), $('trans')]) if (box) rowObs.observe(box, { childList: true });

  return { rect, point, fixed, pinch, reset, view, restore, zoomed, watch, scale: () => s };
})();
