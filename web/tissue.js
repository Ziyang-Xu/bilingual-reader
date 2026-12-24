// The tissue over the translation (护页纸): when it is laid, and what is pressed down under it.
//
// Laid, the translation is a soft grey under a thin white sheet, line for line where it stands, and not to be read. One reads the original
// first; then points at a sentence of the translation, and there the sheet is pressed to the page and the sentence stands clear; one clicked,
// on either page, stays pressed till another is, or Esc. Pointing at the original alone presses nothing: its sentence is found over there by
// the mark on it, and one may still think. The reading glass, set down on it, presses it flat too.
//
// The open book draws its sheet itself (tissue3d.js, in the page's own light). Everywhere else — two spreads, the list, a browser without
// WebGL — it is done here with CSS (style.css, .tl, .tissue-sheet). Not for a book without a translation, nor for slides.
window.Tissue = (() => {
  const $ = (id) => document.getElementById(id);
  const face = /[?&]face=/.test(location.search);       // (the pages' pictures are taken without it: it is laid on them)
  const can = () => !face && !!S.book && !isNative() && !isDeck();
  const on = () => can() && !!PREFS.tissue;
  let held = new Set(), token = -1, n = -1, laid = null;
  function want() {
    const h = new Set(S.sel);
    if (S.pinned) h.add(S.pinned);
    if (S.hover && S.hoverFrom === 'trans') h.add(S.hover);
    return h;
  }
  // (after app.js has painted the pointed at and the picked; the pages laid out anew: their sentences are other elements)
  function paint() {
    const h = on() ? want() : new Set(), anew = token !== S.token || n !== S.zh.size;
    token = S.token; n = S.zh.size;
    let changed = anew && (h.size || held.size);
    for (const f of held) if (!h.has(f)) { changed = true; for (const el of S.zh.get(f) || []) el.classList.remove('pressed'); }
    for (const f of h) if (anew || !held.has(f)) { changed = true; for (const el of S.zh.get(f) || []) el.classList.add('pressed'); }
    held = h;
    if (changed) window.BookAnim?.tissue?.press();
  }
  // the page's sheet for the translation of a page laid out (app.js, openUnit)
  function leaf(sheet) {
    if (face) return;
    sheet.classList.add('tl');
    if (can()) sheet.append(Object.assign(document.createElement('i'), { className: 'tissue-sheet' }));
  }
  // (the page's look changed, or the book)
  function chrome() {
    const now = on(), b = $('tissueBtn');
    document.body.classList.toggle('tissue', now);
    b?.classList.toggle('on', !!PREFS.tissue);
    if (laid !== !!PREFS.tissue && window.BookAnim?.tissue) { laid = !!PREFS.tissue; window.BookAnim.tissue.lay(laid, false); }
  }
  // laid on the page, or taken off it, before one's eyes
  function toggle(v = !PREFS.tissue) {
    if (!can() || v === !!PREFS.tissue) return;
    PREFS.tissue = v; savePrefs();
    laid = v;
    // (a leaf in the air: once it is down)
    const lay = () => window.BookAnim?.tissue?.lay(!!PREFS.tissue, true);
    if (S.turn.state === 'idle') lay(); else addEventListener('turn:idle', lay, { once: true });
    chrome(); paint();
  }
  if (!face) {
    $('tissueBtn') && ($('tissueBtn').onclick = (e) => { e.currentTarget.blur(); toggle(); });
    window.BookAnimReady?.then(() => { if (S.book) chrome(); });
  }
  return { on, can, held: () => held, paint, leaf, chrome, toggle };
})();
