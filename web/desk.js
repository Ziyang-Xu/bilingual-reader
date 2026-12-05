'use strict';
// The books left lying on the desk (docs/design.md §3.3): those read lately, the latest put down on
// top of the lower of two stacks (one, when only a few may lie there); no more of them than asked
// for (0: none, each goes straight back to the bookcase), the one put down longest ago going back
// when there would be more. What lies there is kept here (in this browser); shelf.js lays it out on
// the desk before the bookcase, book.js carries the books to it and from it.
window.Desk = (() => {
  const KEY = 'deskPile', SIZES = [0, 3, 5, 7];
  let st = null;
  try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && Array.isArray(v.list)) st = v; } catch { /* first time */ }
  const fresh = !st;
  st ||= { max: 5, list: [] };
  if (!SIZES.includes(st.max)) st.max = 5;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } };
  const copy = (l) => l.map((b) => ({ id: b.id, s: b.s ? 1 : 0 }));
  const stacks = (max = st.max) => (max >= 5 ? 2 : 1);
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
    st.max = SIZES.includes(m) ? m : 5;
    if (stacks() < 2) st.list.forEach((b) => { b.s = 0; });
    st.list.splice(st.max);
    save();
  }
  // the first time: the books read last (ids, latest first) already there
  function seed(ids) {
    if (!fresh || st.list.length) return;
    for (const id of ids.slice(0, Math.min(3, st.max)).reverse()) st.list.unshift({ id, s: lower(st.list, st.max) });
    save();
  }
  return { SIZES, list: () => copy(st.list), max: () => st.max, stacks, has, plan, commit, revert, take, put, setMax, seed, fresh };
})();
