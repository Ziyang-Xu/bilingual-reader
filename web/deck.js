// A slide deck on the desk (app.js: isDeck). It is not a book: one landscape sheet lies in the window,
// as large as deskplan.js lets it be, the unread sheets under it in a stack and the read ones in a
// pile that peeks out beyond it on the left. Turning is moving a loose sheet: the top one lifts, slides
// left and settles on the pile (forwards); backwards, the pile's top sheet lifts off it and settles over
// the one that lay there. No curl, no spine, no model of a book behind it (book.js does not make one for a deck).
//
// The pile and the stack are drawn here, in #pagebox beside the reader's own row (.deck-pile, .deck-stack: style.css); the row of the
// slide itself (and its marks, its pointing at sentences) is app.js's, as for any printed page.
window.Deck = (() => {
  const $ = (id) => document.getElementById(id);
  const MS = 620;                                         // a sheet's move, ms
  // a number from a page's number, 0..1 (the pile's sheets lie a little askew, the same for the same page)
  const rnd = (p, k) => { const x = Math.sin(p * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  // where the sheet p lies once it is on the pile, from where it lay on top: px right, down, and its angle (degrees)
  function pileAt(p, w) {
    const D = window.DeskPlan;
    return { x: -(D?.PILE ?? .06) * w + (rnd(p, 1) - .5) * w * .006, y: (rnd(p, 2) - .5) * 5 + 2, a: (rnd(p, 3) - .5) * 1.1 };
  }
  const cssOf = (t) => `translate(${t.x}px, ${t.y}px) rotate(${t.a}deg)`;
  let pending = null;                                     // (the pile to be made when the sheet in the air lands: forwards)
  // The picture of the pile's top sheet (the page before the slide that is laid out), asked for and decoded. A pile made as the sheet in the
  // air lands (forwards) had it asked for only then: after a jump, whose page before the slide had not been shown, the sheets lay bare, a
  // cream strip beside the slide, for the frames it took to load and be decoded (a jump has the sheet fading out, nothing over them); and
  // backwards, the pile made as the turn is laid out, the same for a page not shown.
  function prime(d, p) {
    const pages = S.book.pages, at = Math.max(0, pages.indexOf(p));
    if (!at) return null;
    const im = new Image(), q = { im, src: pageSrc(d, pages[at - 1] ?? p - 1, false), ok: false };
    im.alt = ''; im.decoding = 'async'; im.src = q.src;
    q.done = im.decode().then(() => { q.ok = true; }, () => { q.ok = true; });   // (a picture that never comes: the pile laid as before, bare)
    return q;
  }

  function sheetBox(row) {
    const sh = row.querySelector('.sheet:not(.blank)');
    if (!sh) return null;
    const m = $('pagebox'), r = Zoom.rect(sh), b = Zoom.rect(m);
    return { sh, x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height };
  }
  // the sheets lying about this one: those read in a pile on its left (the last read on top, its own picture), those to read in a
  // stack under it (its edge shows a little at the right and below)
  function build(row, d, p, prep) {
    const g = sheetBox(row), box = $('pagebox');
    // (by the book's own list of slides: its pages need not run on without a gap)
    const pages = S.book.pages, at = Math.max(0, pages.indexOf(p)), read = at, unread = pages.length - 1 - at;
    const src = read ? pageSrc(d, pages[at - 1] ?? p - 1, false) : null;
    // (a pile whose picture is not decoded yet is not laid bare, a cream strip: the pile as it was stays, and goes as the new one comes with its picture, or a moment after)
    const late = !!g && !!prep && prep.src === src && !prep.ok;
    const olds = [...box.querySelectorAll(':scope > .deck-pile, :scope > .deck-stack')];
    for (const c of olds) if (!(late && c.classList.contains('deck-pile'))) c.remove();
    if (!g) return;
    const mk = (cls, at) => {
      const el = document.createElement('div');
      el.className = cls;
      Object.assign(el.style, { left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px` });
      if (at) el.style.transform = cssOf(at);
      return el;
    };
    if (read) {
      const pile = mk('deck-pile');
      const n = Math.min(4, read);
      for (let i = n; i >= 1; i--) {                       // (the lowest first; i = 1 is the top one, the page just before this)
        const q = pages[at - i] ?? p - i, s = document.createElement('div');
        s.className = 'pile-sheet' + (i === 1 ? ' top' : '');
        Object.assign(s.style, { transform: cssOf(pileAt(q, g.w)), width: '100%', height: '100%' });
        if (i === 1) {
          const got = prep?.src === src, im = got ? prep.im : new Image();
          if (!got) { im.alt = ''; im.decoding = 'async'; im.src = src; }
          // (not to be had, its book in the cloud: a bare sheet, not the browser's broken picture on it)
          im.onerror = () => im.remove();
          if (!im.complete || im.naturalWidth) s.append(im);
          if (late) {
            pile.style.visibility = 'hidden';
            Promise.race([prep.done, new Promise((r) => setTimeout(r, 700))]).then(() => { pile.style.visibility = ''; for (const c of olds) if (c.classList.contains('deck-pile')) c.remove(); });
          }
        }
        pile.append(s);
      }
      box.prepend(pile);
    }
    if (unread) {
      const stack = mk('deck-stack');
      const n = Math.min(3, unread);
      for (let i = n; i >= 1; i--) {
        const s = document.createElement('div');
        s.className = 'stack-sheet';
        Object.assign(s.style, { transform: `translate(${i * 1.3}px, ${i * 1.3}px)`, width: '100%', height: '100%' });
        stack.append(s);
      }
      box.prepend(stack);
    }
    window.BookAnim?.deckLit?.();                         // (the room's light on them)
  }
  // the slide's row laid out (openUnit): the pile and the stack about it; where the row is for a turn, the pile as it was stays till the
  // sheet in the air lands (forwards), or is the one the sheet lifts from (backwards)
  function lay(row, d, p, turning) {
    row.classList.add('deck-row');
    // (not made if the turn was put down by another book being taken: the pile of the deck that was is no one's now)
    const bid = S.book?.id;
    if (turning && S.turn.dir > 0) {
      const prep = prime(d, p);
      pending = () => { if (S.book?.id === bid && row.isConnected) build(row, d, p, prep); };
      return;
    }
    pending = null;
    build(row, d, p, turning ? prime(d, p) : null);       // (backwards, the pile is made at once, the sheet not yet moving: its picture the same)
  }

  // the turn: rows are the old slide's row, frozen where it was (app.js, freezeForTurn). Forwards that sheet is the one that moves;
  // backwards the new slide's row is, from the pile to where the old one lies
  function turn(rows, dir) {
    const id = S.turn.id, old = rows.find((r) => r.isConnected);
    const fresh = [...$('pagebox').querySelectorAll(':scope > .row:not(.turning)')].pop();
    const mover = dir > 0 ? old : fresh;
    const sh = mover?.querySelector('.sheet:not(.blank)');
    // (nothing to move if the turn was put down while the slide was made ready, or there is no slide on either side)
    if (S.turn.id !== id || S.turn.state === 'idle' || !sh || !fresh || (dir > 0 && !old)) { land(id, rows); return; }
    const jump = S.turn.n > 1, w = sh.offsetWidth;
    // (where it lies on the pile: that of the page that goes on it, or comes off it)
    const t = pileAt(S.units[dir > 0 ? S.turn.from : S.turn.to]?.[0] || 0, w);
    const lift = Math.max(6, w * .018);
    const pose = (f, s, up) => `translate(${t.x * f}px, ${t.y * f - up}px) rotate(${t.a * f}deg) scale(${s})`;
    // (the sheet is taken off to the left, far enough to show the one under it, and put back under it, on the pile: the pile is
    // only a strip beside the slide, so a sheet that went straight there covered the next one till it landed, and that one came at once)
    // (out as far as the room on the left lets it, up to clear of the other sheet, so that it goes under it with nothing of it showing;
    // in a narrow window it goes .62 of its width out, and part of it beyond the edge, as a hand would take it off the table)
    const room = sh.getBoundingClientRect().left - ($('pagebox').closest('main') || document.body).getBoundingClientRect().left;
    const far = Math.min(1.04 * w, Math.max(.62 * w, room + .4 * w));
    const out = `translate(${-far}px, ${t.y * .5 - lift}px) rotate(${t.a * .5 - 1.2}deg) scale(1.035)`;
    const there = [pose(0, 1, 0), out, pose(1, 1, 0)];
    if (dir < 0) there.reverse();
    const other = dir > 0 ? fresh : old;
    for (const r of [mover, other]) if (r && !r.classList.contains('turning')) r.style.position = 'relative';
    // (over the other sheet while it is taken off, under it once it is out: forwards it goes on the pile under the next slide;
    // backwards it comes from under the slide that was, and over it back)
    const zs = dir > 0 ? [24, 24, 22, 22] : [22, 22, 24, 24];
    mover.style.zIndex = zs[0];
    if (other) other.style.zIndex = 23;
    const zAnim = (opt) => mover.animate([{ zIndex: zs[0], offset: 0 }, { zIndex: zs[1], offset: .5 }, { zIndex: zs[2], offset: .501 }, { zIndex: zs[3], offset: 1 }], opt);
    // (a shadow under the sheet that comes up as it lifts and goes as it settles; its own element, so that only its opacity and place
    // change while it moves: a shadow's blur drawn anew at every frame did not make 34 ms)
    const shade = document.createElement('div');
    shade.className = 'deck-lift';
    Object.assign(shade.style, { left: `${sh.offsetLeft}px`, top: `${sh.offsetTop}px`, width: `${sh.offsetWidth}px`, height: `${sh.offsetHeight}px` });
    mover.prepend(shade);
    const opt = { duration: MS * (jump ? .8 : 1), easing: 'cubic-bezier(.45, .05, .25, 1)', fill: 'forwards' };
    const fade = dir > 0 ? [1, 1, jump ? 0 : 1] : [jump ? 0 : 1, 1, 1];
    const anim = sh.animate(there.map((transform, i) => ({ transform, opacity: fade[i], offset: i / 2 })), opt);
    // (the light on it goes with it: as it fell where it lay)
    const lit = mover.querySelector(':scope > .sheet-light')?.animate(there.map((transform, i) => ({ transform, opacity: fade[i], offset: i / 2 })), opt);
    const glow = shade.animate(there.map((transform, i) => ({ transform, opacity: i === 1 ? .9 : 0, offset: i / 2 })), opt);
    const stack = zAnim(opt);
    // (landed once, whichever comes first: the sheet's move done, its animation cancelled by something else, the turn put down; a sheet coming
    // back is put down at once when another turn begins, as a page coming back is: UNTURN)
    let done = false;
    // (what the move put on the rows is taken off here, landed or not: a turn put down before this left the shadow and the sheet's place)
    const end = () => {
      if (done) return; done = true; UNTURN.delete(fin); stack.cancel(); shade.remove();
      if (other?.isConnected && !other.classList.contains('turning')) other.style.position = other.style.zIndex = '';
      if (mover.isConnected && !mover.classList.contains('turning')) {     // (the new slide's row, backwards: where it lies, as before)
        mover.style.position = mover.style.zIndex = '';
        anim.cancel(); glow.cancel(); lit?.cancel();
      }
      land(id, rows);
    };
    const fin = () => { anim.cancel(); glow.cancel(); lit?.cancel(); end(); };
    if (dir < 0) UNTURN.add(fin);
    turnArm(id, fin);
    turnFly(id, MS * 3);
    anim.finished.then(end, end);
  }
  function land(id, rows) {
    if (S.turn.id !== id || S.turn.state === 'idle') return;
    pending?.();
    pending = null;
    for (const r of rows) rowGone(r, id);
    if (!rows.length) turnLand(id);
  }

  return { lay, turn, build };
})();
