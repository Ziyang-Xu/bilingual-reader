// What is taken up in the study and looked at near (the diary, the box of cards): while it is open the pointer and the keys are its, and
// nothing under it on the desk answers them. One at a time. Each has
//   wanted() is it open; click(x, y); down(e) -> is it held and drawn along, then drag(e), up(e); owns(element of the page) is it of it; hover(x, y) -> { tip, over: does it answer a press }; wheel(e); key(e) -> was it its; close(then); load()
let current = null, host = null;
export const hold = (it) => { if (current && current !== it) current.close(); current = it; };
export const letGoOf = (it) => { if (current === it) current = null; };
export const held = () => (current?.wanted() ? current : null);

// h: { el() the study's canvas, browsing() is one in the study }
export function listen(h) {
  const first = !host;
  host = h;
  if (!first || typeof window === 'undefined') return;
  const mine = () => (host.browsing() ? held() : null);
  const onDesk = (e) => e.target === host.el();
  const stop = (e) => { e.stopImmediatePropagation(); };
  let drawn = null;                                        // (what is held under the finger)
  addEventListener('pointerdown', (e) => { const d = mine(); if (!d || !onDesk(e)) return; stop(e); if (e.button === 0 && d.down?.(e)) { drawn = d; host.el().setPointerCapture?.(e.pointerId); } }, true);
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => { const d = drawn; drawn = null; if (d) { stop(e); d.up(e); } else if (mine() && onDesk(e)) stop(e); }, true);
  for (const type of ['contextmenu', 'dblclick']) addEventListener(type, (e) => { if (mine() && onDesk(e)) { stop(e); if (type === 'contextmenu') e.preventDefault(); } }, true);
  addEventListener('click', (e) => {
    const d = mine();
    if (!d) return;
    if (onDesk(e)) { stop(e); d.click(e.clientX, e.clientY); }
    else if (!d.owns?.(e.target) && e.target.closest?.('button, a, select, input')) d.close();   // (to the cases, back to reading: put away, the click gone on)
  }, true);
  addEventListener('pointermove', (e) => {
    if (drawn) { stop(e); drawn.drag(e); return; }
    const d = mine();
    if (!d || !onDesk(e)) return;
    stop(e);
    const w = d.hover(e.clientX, e.clientY) || {}, el = host.el();
    if (el.title !== (w.tip || '')) el.title = w.tip || '';
    el.classList.toggle('over', !!w.over);
  }, true);
  addEventListener('wheel', (e) => { const d = mine(); if (d && onDesk(e) && !e.ctrlKey) { e.preventDefault(); stop(e); d.wheel?.(e); } }, { capture: true, passive: false });
  addEventListener('keydown', (e) => { const d = mine(); if (d && !e.metaKey && !e.ctrlKey && !e.altKey && !['Shift', 'Tab'].includes(e.key) && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') && d.key(e)) { e.preventDefault(); stop(e); } }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) host.things?.().forEach((it) => it.load?.()); });
}
