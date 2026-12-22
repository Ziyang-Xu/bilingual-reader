'use strict';
// The books kept on the desk (docs/design.md §3.3): those read lately, standing in the book slide at
// the back of the desk, the latest put in at its left end; no more of them than asked for (0: none,
// each goes straight back to the bookcase), the one put in longest ago going back when there would be
// more (first in, first out), or all of them at once (clear). What stands there is kept here (in this
// browser); shelf.js stands them in the slide, book.js carries the books to it and from it.
window.Desk = (() => {
  const KEY = 'deskPile', SIZES = [0, 4, 8, 12];
  let st = null;
  try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && Array.isArray(v.list)) st = v; } catch { /* first time */ }
  const fresh = !st;
  st ||= { max: 8, list: [] };
  if (!SIZES.includes(st.max)) st.max = 8;
  // (what stands there is what this machine keeps of a library in the cloud: the server told after each change, the
  // open book with it (open(): set by app.js), and it gives back the rest — serve.py /api/local sync)
  let syncT = 0;
  const sync = () => {
    clearTimeout(syncT);
    syncT = setTimeout(() => {
      const body = JSON.stringify({ sync: true, desk: st.list.map((b) => b.id), open: api.open?.() || null });
      fetch('api/local', { method: 'POST', body, keepalive: true }).catch(() => {});
    }, 1500);
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } sync(); };
  const copy = (l) => l.map((b) => ({ id: b.id, s: b.s ? 1 : 0 }));
  const stacks = () => 1;                                         // (one row, in the slide)
  // the stack a book put down goes on: the lower one
  function lower(list, max) {
    if (stacks(max) < 2) return 0;
    const n = list.reduce((a, b) => a + (b.s ? 1 : 0), 0);
    return n < list.length - n ? 1 : 0;
  }
  const has = (id) => st.list.some((b) => b.id === id);
  // what changes when `next` is taken up and `prev` (one that may lie there) put down; nothing done
  // yet. before: the desk as it is; after: as it will be; over: those going back to the bookcase
  function plan(prev, next, canLie = true) {
    const before = copy(st.list);
    const list = copy(st.list).filter((b) => b.id !== next && b.id !== prev);
    const put = !!(prev && prev !== next && canLie && st.max > 0);
    if (put) list.unshift({ id: prev, s: lower(list, st.max) });
    const over = list.splice(st.max).map((b) => b.id);
    return { prev, next, before, after: list, put, over, fromPile: before.some((b) => b.id === next) };
  }
  function commit(p) { st.list = copy(p.after); save(); }
  function revert(p) { st.list = copy(p.before); save(); }            // (not carried out after all)
  function take(id) { if (!has(id)) return; st.list = st.list.filter((b) => b.id !== id); save(); }
  // from the bookcase onto the desk (looked at, not read): the plan of it, done
  function put(id) {
    const p = plan(id, null);
    commit(p);
    return p;
  }
  function setMax(m) {
    st.max = SIZES.includes(m) ? m : 8;
    if (stacks() < 2) st.list.forEach((b) => { b.s = 0; });
    st.list.splice(st.max);
    save();
  }
  // all of them back to the bookcase at once; those that were there
  function clear() { const ids = st.list.map((b) => b.id); st.list = []; save(); return ids; }
  // the first time: the books read last (ids, latest first) already there
  function seed(ids) {
    if (!fresh || st.list.length) return;
    for (const id of ids.slice(0, Math.min(3, st.max)).reverse()) st.list.unshift({ id, s: lower(st.list, st.max) });
    save();
  }
  const api = { SIZES, list: () => copy(st.list), max: () => st.max, stacks, has, plan, commit, revert, take, put, setMax, clear, seed, fresh, sync, open: null };
  return api;
})();
