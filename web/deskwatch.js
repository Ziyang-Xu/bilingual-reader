// Where the watch (watch.js) lies, and how it is seen. One watch, one place on the desk: beside the
// open book, in a column the reader leaves for it at the window's left or right; or wherever on the
// desk it has been set down in the study.
//
// It is a thing of the desk, in the scene: behind the reader's pages and in the study the same one at
// the same place, at its true size. Only where the desk is not drawn behind the reader a small
// renderer of its own draws it over the window, as the scene would from square above.
//
// Desk mm: x from the desk's middle (the open book's) to the right, y up (the study's desk, shelf.js).
import * as THREE from './vendor/three.module.js';
import { makeWatch, EXTENT, REST } from './watch.js?v=1798102428';

const KEY = 'studyWatch';
const FACE = /[?&]face=/.test(location.search);
const ROOM = 58;                                     // mm of the window kept for it beside the book
const DAY = [-0.4, -0.52, 0.76];                     // (the desk's daylight, as shelf.js casts its things')
const TURN = 1150;                                   // ms to turn it over
const [X0, X1, Y0, Y1] = EXTENT;

// env: kit { T, canvas, LU }, mm() (the scene's px a mm of the desk), px(X, Y, h) (the window's px of a point of the desk h mm up, and px a mm there), view() (how the reader sees the
// desk: { x, y: where its middle is in the window, s: px a mm }), plan() (the layout's places,
// deskplan.js), desk() (drawn behind the reader), repaint(), zt() (the table's height under the book, in the reader's px), deskZ (in the world),
// light() (the shared lights set as the reader's), relayout() (the reader laid out again), laid()
// (whether it has been yet: how it sees the desk is known), bound() (the scene draws the desk, or will: the overlay below is not
// drawn then — over the scene, or in the frames of the hand-over, it was a second watch, lit as the reader's things are, not as the desk's)
export function deskWatch(env) {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } })();
  const st = {
    side: saved.side === 'right' ? 'right' : 'left',
    at: Array.isArray(saved.at) && saved.at.every(Number.isFinite) ? saved.at : null,   // (null: beside the book)
    over: !!saved.over,                              // turned over, its movement up
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } };

  // ---------------------------------------------------------------- where
  // is there room for it beside the book at all (a wide enough window)
  const fits = () => window.DeskPlan.wide(innerWidth, innerHeight);
  // the column kept for it beside the book: { side, px }, or null (the bookmark kept off it)
  function reserve() { return !FACE && !st.at && fits() ? { side: st.side, px: Math.round(ROOM * env.view().s) } : null; }
  const keptAs = () => (st.at ? '' : st.side);
  // where it lies (desk mm): set down somewhere, or beside the book as the layout has it
  const beside = () => env.plan()?.watchHome || [(st.side === 'right' ? 1 : -1) * 250, 8];
  const spot = () => st.at || beside();
  // as the reader sees it (px, and px a mm)
  // (over the desk drawn behind the reader, seen from over the book: where its middle is on the window,
  // a little above the table, and px a mm there; else as the reader's plane has it)
  function pose() {
    const v = env.view(), [X, Y] = spot();
    if (env.px && env.desk?.()) { const [x, y, s] = env.px(X, Y, 6); return { x, y, s, X, Y }; }
    // (no desk drawn: laid where the eye over the book would see it, deskplan.js)
    const lie = env.plan()?.lie || 1;
    return { x: v.x + X * v.s / lie, y: v.y - Y * v.s / lie, s: v.s, X, Y };
  }
  // in the scene's px (x right, y down)
  const onDesk = (p) => ({ x: innerWidth / 2 + p.X * env.mm(), y: innerHeight / 2 - p.Y * env.mm(), s: env.mm() });
  const box = (p, m = 0) => [p.x + (X0 - m) * p.s, p.y - (Y1 + m) * p.s, p.x + (X1 + m) * p.s, p.y - (Y0 - m) * p.s];
  // whether the reader shows it: laid out as an open book, the watch beside it or clear of it
  function inReader() {
    const c = document.body.classList;
    if (FACE || !(c.contains('book') || c.contains('deck')) || ['face', 'mode-list', 'layout-tb', 'shelf', 'unlaid'].some((k) => c.contains(k))) return false;
    // (nothing laid out yet, there is no telling how large it is seen: drawn then, at the opening,
    // it was three times its size)
    if (!env.plan() || !env.laid()) return false;
    if (!st.at && !fits()) return false;
    // (it lies on the desk: what of it is in the window is seen, the rest is past the edge. Hidden
    // whole as soon as it reached past, it vanished when the drawer drew the view aside)
    const [l, t, r, b] = box(pose()), some = 8 * pose().s;
    if (r < some || l > innerWidth - some || b < some || t > innerHeight - some) return false;
    return !st.at || ![...document.querySelectorAll('.sheet:not(.blank)')].some((el) => { const q = el.getBoundingClientRect(); return q.right > l && q.left < r && q.bottom > t && q.top < b; });
  }

  // ---------------------------------------------------------------- turning over
  let turnAt = -1e9;
  const turn = (now) => ({ to: st.over ? 1 : 0, p: Math.max(0, Math.min(1, (now - turnAt) / TURN)) });
  const turning = (now = performance.now()) => now - turnAt < TURN;
  function flip() {
    const now = performance.now();
    if (turning(now)) return st.over;                 // (let it be set down first)
    turnAt = now;
    st.over = !st.over;
    save(); wake();
    document.dispatchEvent(new Event('watchchange'));
    return st.over;
  }
  // the way to the light from where it lies (world: window x, -y, z): the lamp when lit, else the day
  function toLight(p, zt) {
    const L = env.kit.LU.lampS.value;
    if (L.w < 0.5) return DAY;
    const d = new THREE.Vector3(L.x - p.x, -(L.y - p.y), L.z - zt).normalize();
    return [d.x, d.y, d.z];
  }
  const put = (w, p, zt, swell = 0) => {
    w.group.matrix.makeTranslation(p.x, -p.y, zt - REST * p.s).multiply(_s.makeScale(p.s, p.s, p.s));
    w.group.matrixWorldNeedsUpdate = true;
    w.pose(Date.now(), turn(performance.now()), toLight(p, zt), swell);
  };
  const _s = new THREE.Matrix4();

  // ---------------------------------------------------------------- in the study's scene
  let far = null;
  // put into the scene (book.js frame(), before it is drawn); shown: whether it is to be seen
  function inScene(scene, shown) {
    if (!far) {
      far = makeWatch(env.kit);
      far.group.matrixAutoUpdate = false;
      far.ready.then(() => document.dispatchEvent(new Event('watchchange'))).catch((e) => console.warn('watch:', e));
    }
    if (far.group.parent !== scene) scene.add(far.group);
    shown &&= !held?.moved;                             // (taken up over the reader: drawn over its pages)
    far.group.visible = shown;
    if (shown) {
      const p = pose();
      put(far, onDesk(p), env.deskZ ?? env.zt());
    }
    return far.group;
  }
  // made, and its model had, before the desk is first shown (it popped in after)
  function prime(scene) {
    if (!far) inScene(scene, false);
    return far.ready.catch(() => {});
  }
  // a line of sight (world) meeting it
  function hit(origin, dir) {
    if (!far?.group.visible || dir.z > -1e-6) return false;
    const p = onDesk(pose()), t = ((env.deskZ ?? env.zt()) + 4 * p.s - origin.z) / dir.z;
    if (t <= 0) return false;
    const x = (origin.x + dir.x * t - p.x) / p.s, y = (origin.y + dir.y * t + p.y) / p.s;
    return Math.hypot(x, y) < 26 || (y > 0 && y < 46 && Math.abs(x) < 10) || (y >= 46 && y < Y1 && Math.abs(x) < 20);
  }
  // carried about the desk (a point of the table in the scene's px), then set down: near its column
  // beside the book, laid into it
  let grab = null, kept = '';
  function carry(x, y) {
    if (!grab) { const p = onDesk(pose()); grab = [p.x - x, p.y - y]; kept = keptAs(); }
    const s = env.mm(), px = x + grab[0], py = y + grab[1];
    st.at = [Math.round((px - innerWidth / 2) / s), Math.round((innerHeight / 2 - py) / s)];
  }
  function drop() {
    grab = null;
    if (!st.at) return;
    const [hx, hy] = env.plan()?.watchHome || beside(), half = Math.abs(hx);
    if (fits() && Math.abs(Math.abs(st.at[0]) - half) < 34 && Math.abs(st.at[1] - hy) < 60) { st.side = st.at[0] > 0 ? 'right' : 'left'; st.at = null; }
    save();
    if (keptAs() !== kept) env.relayout();            // (the book laid out again: with its room, or without)
  }
  function reset() {
    const was = keptAs();
    st.at = null; st.side = 'left'; if (st.over) { turnAt = -1e9; flip(); }
    save(); wake();
    if (keptAs() !== was) env.relayout();
  }
  // what it covers of the desk, for other things not to be set on it: circles along it (desk mm)
  function keep() {
    const [X, Y] = spot();
    return [[0, 25], [36, 11], [62, 17], [80, 17], [97, 18]].map(([dy, radius]) => ({ id: 'watch', X, Y: Y + dy, radius }));
  }

  // ---------------------------------------------------------------- over the reader
  let el = null, hitEl = null, gl = null, scene = null, cam = null, near = null, timer = 0, held = null, lifted = null;
  function build() {
    el = document.createElement('canvas'); el.className = 'watch-read';
    hitEl = document.createElement('div'); hitEl.className = 'watch-hit';
    hitEl.title = '怀表（点一下翻过来看机芯；拖到书的另一边）';
    document.body.append(el, hitEl);
    hitEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      hitEl.setPointerCapture(e.pointerId);
      held = { x: e.clientX, dx: 0, moved: false };
    });
    hitEl.addEventListener('pointermove', (e) => {
      if (!held) return;
      held.dx = e.clientX - held.x;
      if (Math.abs(held.dx) > 8) held.moved = true;
      if (held.moved) wake();
    });
    const done = (e) => {
      if (!held) return;
      const h = held; held = null;
      if (!h.moved) { if (e.type === 'pointerup') flip(); return; }
      if (lifted) lift(false);                         // (set down before the pages are laid out again)
      if (el && env.desk?.()) el.hidden = true;
      const was = keptAs();
      st.side = e.clientX < innerWidth / 2 ? 'left' : 'right'; st.at = null;
      save();
      if (keptAs() !== was) env.relayout();
      wake();
    };
    hitEl.addEventListener('pointerup', done);
    hitEl.addEventListener('pointercancel', done);
    return true;
  }
  // its own renderer and its own watch: made when it is first drawn. Where the scene draws the desk it never is (the model's
  // shadow alone took 0.6 s of the opening, and a second WebGL context drew a watch under the scene every 170 ms)
  let glFailed = false;
  function buildGL() {
    if (gl) return true;
    if (glFailed) return false;
    try { gl = new THREE.WebGLRenderer({ canvas: el, alpha: true, antialias: true, premultipliedAlpha: true }); } catch (e) { console.warn('watch: WebGL', e); glFailed = true; return false; }
    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    gl.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    cam = new THREE.Camera(); cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false;
    near = makeWatch(env.kit);
    near.group.matrixAutoUpdate = false;
    scene.add(near.group);
    near.ready.then(() => wake()).catch((e) => console.warn('watch:', e));
    return true;
  }
  // where it is taken hold of, over the watch as it lies
  function placeHit(p, dx = 0) {
    Object.assign(hitEl.style, { left: `${p.x - 25 * p.s + dx}px`, top: `${p.y - Y1 * p.s}px`, width: `${50 * p.s}px`, height: `${(Y1 - Y0) * p.s}px` });
  }
  // drawn into its own part of the window, as the scene's camera sees it square over the book (only
  // where the desk behind the reader is not drawn: book.js)
  function draw() {
    if (!buildGL()) return;
    const p = pose(), dpr = devicePixelRatio || 1, snap = (v) => Math.round(v * dpr) / dpr;
    const [l0, t0, r0, b0] = box(p, 30);              // (room for it taken up, and its shadow gone out)
    const l = snap(l0), t = snap(t0), w = snap(r0) - l, h = snap(b0) - t;
    const dx = held?.moved ? held.dx : 0;
    el.style.left = `${l}px`; el.style.top = `${t}px`; el.style.width = `${w}px`; el.style.height = `${h}px`;
    el.style.transform = dx ? `translateX(${dx}px)` : '';
    placeHit(p, dx);
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { gl.setPixelRatio(dpr); gl.setSize(w, h, false); }
    cam.projectionMatrix.set(2 / w, 0, 0, -2 * l / w - 1, 0, 2 / h, 0, 2 * t / h + 1, 0, 0, -1 / 6000, 0, 0, 0, 0, 1);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    env.light();
    put(near, p, env.zt(), 1 / 560);                  // (square over it: the nearness of the lifted drawn in)
    gl.render(scene, cam);
  }
  // taken up (its picture made, the one in the scene gone) or set down again
  function lift(up) {
    if (up) {
      lifted = { pic: null };
      if (env.desk?.() && far) {
        const p = pose(), [l, t, r, b] = box(p, 6);
        const x = Math.floor(l), y = Math.floor(t), w = Math.ceil(r) - x, h = Math.ceil(b) - y;
        lifted.pic = env.alone(far.group, x, y, w, h);
        if (lifted.pic) {
          lifted.pic.className = 'watch-read watch-lifted';
          Object.assign(lifted.pic.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
          document.body.append(lifted.pic);
        }
        env.repaint(null);
      }
    } else {
      lifted?.pic?.remove(); lifted = null;
      if (env.desk?.()) env.repaint(null);
    }
  }
  function tick() {
    clearTimeout(timer); timer = 0;
    const on = !document.hidden && inReader();
    if (el) el.hidden = hitEl.hidden = !on;
    if (!on) { if (lifted && !held) lift(false); return; }
    if (!el && !build()) return;
    el.hidden = hitEl.hidden = false;
    // (carried across the book it is over it: while held, a picture of it as the desk has it goes
    // over the pages — in the scene behind them it went under the book)
    const up = !!held?.moved;
    if (up !== !!lifted) lift(up);
    if (up && lifted?.pic) {
      el.hidden = true;
      lifted.pic.style.transform = `translateX(${held.dx}px)`;
      placeHit(pose(), held.dx);
    } else if (env.desk?.() && !up) {                // (in the scene behind the reader: drawn there)
      el.hidden = true;
      const p = pose();
      placeHit(p, held?.moved ? held.dx : 0);
      // (lying still, only its face or its works move: that alone drawn again)
      env.repaint(turning(performance.now()) ? null : { x: p.x - 27 * p.s, y: p.y - 27 * p.s, w: 54 * p.s, h: 54 * p.s });
    } else if (env.bound?.() && !up) {                 // (the scene draws the desk, or will: its watch is the one, no second over it)
      el.hidden = true;
      placeHit(pose());
    } else draw();
    // the second hand's next beat; the balance and the turning over drawn smoothly
    const now = performance.now(), beat = 1000 / 6;
    timer = setTimeout(tick, turning(now) || held?.moved ? 16 : st.over ? 33 : beat - (Date.now() % beat) + 4);
  }
  function wake() { if (!FACE) { clearTimeout(timer); timer = setTimeout(tick, 0); } }
  if (!FACE) {
    new MutationObserver(wake).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', wake);
    document.addEventListener('visibilitychange', wake);
    document.addEventListener('lampchange', wake);
    document.addEventListener('bookcase', wake);
    wake();
  }

  // drawn now, not at the next tick (a view transition about to take its picture)
  function refresh() { if (!FACE) { clearTimeout(timer); tick(); } }

  return {
    reserve, inReader, inScene, prime, hit, carry, drop, reset, keep, flip, turning, wake, refresh,
    group: () => far?.group,
    get over() { return st.over; },
    state: () => ({ ...st, pose: pose(), shown: inReader() }),
  };
}
