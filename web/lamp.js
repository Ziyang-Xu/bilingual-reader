// The lamp: a desk lamp out of the picture, over the open book. Its light falls on the book in a
// round or oval pool, warm at the heart, and the table and the far corners of the pages lie in
// the dark. It can be moved (drag its spot) and its pool made larger, flatter, darker round.
//
// It is one layer over the book and the page turn (#lamp), painted once and then only laid over
// whatever is beneath, in plain alpha: no blend mode, no filter, which would have the browser mix
// it afresh with every frame of a turn. The turning leaf is lit by it too (pagecurl.js reads
// Lamp.at(): the side of the roll towards the lamp is bright, its shadow falls away from it).
// The pictures of the pages for the turn are taken without it (face mode), so the leaf and the
// page it becomes are lit by the same layer and still match to the pixel.
//
// Kept apart from the reading settings (PREFS): those go with every picture the server takes,
// and moving the lamp would have had every picture taken again.
const Lamp = (() => {
  const DEF = { on: false, x: 0.45, y: 0.38, size: 0.7, oval: 1.5, dark: 0.55, warm: 0.6 };
  let L = { ...DEF, ...JSON.parse(localStorage.getItem('lamp') || '{}') };
  const save = () => localStorage.setItem('lamp', JSON.stringify(L));
  const face = /[?&]face=/.test(location.search);
  let el = null, knob = null;

  // an 8-bit gradient this wide and this dark shows in bands: a little noise over it breaks them
  function dither() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), im = x.createImageData(64, 64);
    for (let i = 0; i < im.data.length; i += 4) {
      const v = Math.random() < 0.5 ? 0 : 255;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 3;
    }
    x.putImageData(im, 0, 0);
    return c.toDataURL();
  }

  const on = () => L.on && document.body.classList.contains('book');
  // where the lamp stands, in the window's px: over its spot, as high as its pool is wide
  function at() {
    if (!on()) return null;
    const W = innerWidth, H = innerHeight, R = radius();
    return { x: L.x * W, y: L.y * H, h: R * 1.15 };
  }
  // the pool's radius (where the dark is full), before it is made oval
  const radius = () => L.size * 0.5 * Math.hypot(innerWidth, innerHeight);

  function paint() {
    if (!el) return;
    el.hidden = !on();
    document.getElementById('lampBtn')?.classList.toggle('on', L.on);
    if (el.hidden) return;
    const R = radius(), rx = R * Math.sqrt(L.oval), ry = R / Math.sqrt(L.oval);
    const at = `${(L.x * 100).toFixed(2)}% ${(L.y * 100).toFixed(2)}%`;
    // light falls off from the middle of the pool, slowly, then over its rim into the dark
    const stops = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, k = Math.min(1, Math.max(0, (t - 0.2) / 0.8)), f = k * k * (3 - 2 * k);
      stops.push(`rgba(12, 7, 3, ${(L.dark * f ** 1.15).toFixed(3)}) ${(t * 100).toFixed(1)}%`);
    }
    const dark = `radial-gradient(${rx.toFixed(0)}px ${ry.toFixed(0)}px at ${at}, ${stops.join(', ')})`;
    // the warm heart of the pool, and its glow fading out towards the rim
    const w = L.warm;
    const glow = `radial-gradient(${(rx * 0.75).toFixed(0)}px ${(ry * 0.75).toFixed(0)}px at ${at}, ` +
      `rgba(255, 214, 150, ${(0.10 * w).toFixed(3)}) 0%, rgba(255, 196, 120, ${(0.07 * w).toFixed(3)}) 35%, ` +
      `rgba(255, 180, 100, ${(0.03 * w).toFixed(3)}) 65%, rgba(255, 170, 90, 0) 100%)`;
    const bg = `url(${el.dataset.noise}), ${glow}, ${dark}`;
    if (bg !== el.dataset.bg) {          // (painted again only when it changes: called on every class change of the page)
      el.dataset.bg = bg; el.style.backgroundImage = bg;
      knob.style.left = `${L.x * 100}%`; knob.style.top = `${L.y * 100}%`;
    }
  }

  function ui() {
    const $ = (id) => document.getElementById(id);
    const pop = $('lampPop'), btn = $('lampBtn');
    if (!pop || !btn) return;
    const fmt = { lampDark: (v) => `${Math.round(v * 100)}%`, lampSize: (v) => `${v.toFixed(2)}×`,
      lampOval: (v) => `${v.toFixed(2)}`, lampWarm: (v) => `${Math.round(v * 100)}%` };
    const keys = { lampDark: 'dark', lampSize: 'size', lampOval: 'oval', lampWarm: 'warm' };
    const show = () => {
      $('lampOn').checked = L.on;
      for (const [id, k] of Object.entries(keys)) { $(id).value = L[k]; $(id + 'V').textContent = fmt[id](L[k]); }
    };
    const adjusting = (a) => document.body.classList.toggle('lamp-adjust', a);
    btn.onclick = (e) => {
      e.stopPropagation();
      pop.hidden = !pop.hidden;
      if (!pop.hidden && !L.on) { L.on = true; save(); paint(); }   // opening it is wanting the lamp
      show(); adjusting(!pop.hidden);
    };
    pop.onclick = (e) => e.stopPropagation();
    document.addEventListener('click', () => { pop.hidden = true; adjusting(false); });
    $('lampOn').onchange = (e) => { L.on = e.target.checked; save(); paint(); };
    for (const [id, k] of Object.entries(keys)) $(id).oninput = (e) => { L[k] = +e.target.value; save(); show(); paint(); };
    $('lampReset').onclick = () => { L = { ...DEF, on: L.on }; save(); show(); paint(); };
    show();
  }

  // the lamp's spot: drag it to move the lamp; a double click puts it back
  function drag() {
    knob.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      knob.setPointerCapture(e.pointerId);
      const move = (ev) => {
        L.x = Math.min(1.2, Math.max(-0.2, ev.clientX / innerWidth));
        L.y = Math.min(1.2, Math.max(-0.2, ev.clientY / innerHeight));
        paint();
      };
      const up = () => { knob.removeEventListener('pointermove', move); save(); };
      knob.addEventListener('pointermove', move);
      knob.addEventListener('pointerup', up, { once: true });
    });
    knob.addEventListener('click', (e) => e.stopPropagation());
    knob.addEventListener('dblclick', (e) => { e.stopPropagation(); L.x = DEF.x; L.y = DEF.y; save(); paint(); });
  }

  function init() {
    if (face) return;
    el = document.createElement('div'); el.id = 'lamp'; el.hidden = true;
    el.dataset.noise = dither();
    knob = document.createElement('div'); knob.id = 'lampKnob'; knob.title = '拖动移动灯光 · 双击复位';
    document.body.append(el, knob);
    ui(); drag(); paint();
    addEventListener('resize', paint);
    // book mode comes and goes with the layout: the lamp with it
    new MutationObserver(paint).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  return { at };
})();
window.Lamp = Lamp;
