'use strict';
// The paper's caliper, one for all that is made of it: the open book's two stacks and its case (book.js),
// the reader's page edges beside the pages (app.js), the books on the shelf and the desk (shelf.js).
// A leaf (two printed pages) of ordinary book paper is about a tenth of a mm; a long book is printed
// on thinner paper (else it could not be bound: a thousand pages of that would stand a hand high),
// and the longest, a Pléiade or a bible, on India paper, about 0.04. So from 300 printed pages the
// leaf grows thinner with the logarithm of the page count, to 0.045 mm at 1500, and no thinner than 0.035.
window.Paper = (() => {
  const LEAF = 0.10, THIN = 0.045, FLOOR = 0.035, FROM = 300, TO = 1500;
  // a leaf of a book of n printed pages, mm
  const leaf = (n) => {
    const f = Math.log(Math.max(1, n || 0) / FROM) / Math.log(TO / FROM);
    return f <= 0 ? LEAF : Math.max(FLOOR, LEAF * (THIN / LEAF) ** f);
  };
  // the whole block of its pages, mm (two printed pages to a leaf)
  const block = (n) => Math.max(0, n || 0) / 2 * leaf(n);
  return { leaf, block };
})();
