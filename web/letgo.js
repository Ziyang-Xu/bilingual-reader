// The pictures textures are made from, let go of once they are on the graphics card. A canvas or a decoded picture kept beside its
// texture is the same picture held twice (and a large canvas is itself on the card): of the study's 3.4 GB, 1.1 were these.
// For a picture nobody draws from again, and a texture whose picture does not change. If the card is lost they cannot be laid on it
// again: the page is loaded anew then (book.js, renderer()).
export function letGo(t) {
  if (window.__keepPictures) return t;                   // (tools/bake/export.mjs takes each thing's colour from its picture)
  t.onUpdate = () => {                                   // (three.js: the picture has just been laid on the card)
    t.onUpdate = null;
    const im = t.image, width = im?.width, height = im?.height;
    if (!(width > 0)) return;
    t.image = { width, height };                         // (its size is still asked for)
    if (im.close) im.close(); else if (im.getContext) im.width = im.height = 0;
  };
  return t;
}
// A texture that is the same whatever the window and the books are: made once for as long as the page is open, not with every new shelf
// (a window resized, a book begun), so that what it is made from is wanted once only
const ever = new Map();
export function forever(key, make) {
  let t = ever.get(key);
  if (!t) { t = make(); t.keep = true; ever.set(key, letGo(t)); }
  return t;
}
